import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConversationCostSummary } from "$lib/server/services/analytics";
import {
	assignPendingWritesToAssistantMessage,
	listPendingWritesForConversation,
} from "$lib/server/services/connections/pending-writes";
import type { ContextDebugState } from "$lib/server/services/knowledge/context-types";
import type { ArtifactSummary } from "$lib/server/services/knowledge/types";
import type {
	ChatMessage,
	ToolCallEntry,
} from "$lib/server/services/messages-types";
import type { NormalChatContinuationSnapshot } from "$lib/server/services/normal-chat-model";
import { getProjectReferenceContext } from "$lib/server/services/task-state";
import type { TaskState } from "$lib/server/services/task-state/types";
import type { UiMessageStreamPart } from "$lib/services/ai-sdk-ui-stream-contract";
import {
	SERVER_STREAM_TIMELINE_MARKS,
	STREAM_TIMELINE_PAYLOAD_VERSION,
	type StreamTimelineTerminalPayload,
} from "$lib/services/stream-timeline";
import type { InstructionSuggestion } from "$lib/shared/instructions";
import {
	registerActiveChatStream,
	requestActiveChatStreamStop,
	unregisterActiveChatStream,
} from "./active-streams";
import type { AskResumeCapture } from "./ask-questions";
import type { LegacyContextTraceSectionInput } from "./context-trace";
import { decodeUiMessageStreamParts } from "./stream";
import { completeStreamTurn } from "./stream-completion";

// The post-turn side effects finalize.ts fans out to now live in
// ./finalize-steps and message creation in $lib/server/services/messages;
// completeStreamTurn no longer injects them. Seam at those module boundaries so
// these glue tests can still assert on exactly what finalize hands each step.
const {
	mockCreateMessage,
	mockPersistUserTurnAttachments,
	mockPersistAssistantTurnState,
	mockPersistAssistantEvidence,
	mockRunPostTurnTasks,
	mockRecordAssistantTurnAnalytics,
	mockRecordCompletedTurnContextUsage,
	mockGenerateFollowUpSuggestions,
	mockResolveTurnReplyLanguage,
	mockListMessageWindow,
	mockGetConversation,
	mockStampAskQuestion,
	mockSettleAskQuestion,
	mockUpdateAssistantToolCallResult,
} = vi.hoisted(() => ({
	mockStampAskQuestion: vi.fn(),
	mockSettleAskQuestion: vi.fn(),
	mockUpdateAssistantToolCallResult: vi.fn(),
	mockGetConversation: vi.fn(),
	mockCreateMessage: vi.fn(),
	mockPersistUserTurnAttachments: vi.fn(),
	mockPersistAssistantTurnState: vi.fn(),
	mockPersistAssistantEvidence: vi.fn(),
	mockRunPostTurnTasks: vi.fn(),
	mockRecordAssistantTurnAnalytics: vi.fn(async () => undefined),
	mockRecordCompletedTurnContextUsage: vi.fn(),
	mockGenerateFollowUpSuggestions: vi.fn(),
	mockResolveTurnReplyLanguage: vi.fn(),
	mockListMessageWindow: vi.fn(async () => ({
		messages: [] as Array<{ role: string; content: string }>,
		hasMoreBefore: false,
	})),
}));

// Owner idea (variant A) — seamed exactly like the other control-model-backed
// post-turn steps in this file (finalize-steps etc.): the glue tests below
// assert what completeStreamTurn hands this seam and what it does with the
// result, never the real control model.
vi.mock("./follow-up-suggestions", async (importOriginal) => ({
	generateFollowUpSuggestions: mockGenerateFollowUpSuggestions,
	FOLLOW_UP_SUGGESTIONS_HISTORY_MESSAGE_LIMIT: 6,
	goneMarkLettersOf: (
		await importOriginal<typeof import("./follow-up-suggestions")>()
	).goneMarkLettersOf,
}));

// A reply that paused to ask is tied to its question by finalize (the store is
// tested on a real database in ask-questions.test.ts): the glue tests below
// assert what completeStreamTurn hands it and what the terminal frame says of it.
vi.mock("./ask-questions", () => ({
	stampAskQuestion: mockStampAskQuestion,
	// a segment that carries a reply on from an answer settles the question it answers
	settleAskQuestion: mockSettleAskQuestion,
}));

// The language of the conversation for the person, named after the reply
// (reply-language.ts), seamed: the glue tests below assert what
// completeStreamTurn asks it and what it does with the answer; the reader and
// the call are tested in language.test.ts, conversation-language.test.ts and
// reply-language.test.ts.
vi.mock("./reply-language", () => ({
	resolveTurnReplyLanguage: mockResolveTurnReplyLanguage,
}));

// Post-turn prompt usage write (context usage ring). Seamed so the glue
// tests can assert what completion hands it and what it carries back onto
// the terminal metadata / finalize without a database.
vi.mock("$lib/server/services/chat-turn/context-usage", () => ({
	recordCompletedTurnContextUsage: mockRecordCompletedTurnContextUsage,
}));

// A stopped turn asks whether its conversation is still there before it saves
// anything (completeStreamTurn: deleting a chat stops its reply first).
vi.mock("$lib/server/services/conversations", () => ({
	getConversation: mockGetConversation,
}));

vi.mock("$lib/server/services/messages", () => ({
	createMessage: mockCreateMessage,
	updateAssistantToolCallResult: mockUpdateAssistantToolCallResult,
	updateMessageEvidence: vi.fn(async () => undefined),
	updateMessageWebCitationAudit: vi.fn(async () => undefined),
	listConversationMessagesForExport: vi.fn(async () => []),
	// The bounded prior-turn window completion reads for the follow-up
	// suggester (see the recentHistory block in stream-completion.ts).
	listMessageWindow: mockListMessageWindow,
}));

// The activity rows a turn's tool calls leave are not what these tests are
// about, and the messages they would point at are mocked: left real, each write
// fails its foreign key and logs. Plain functions, so vi.resetAllMocks() leaves them.
vi.mock("$lib/server/services/activity-events", () => ({
	recordToolCallActivityEvents: async () => undefined,
	recordSkillUseActivityEvent: async () => undefined,
	recordTurnOriginActivityEvent: async () => undefined,
}));

vi.mock("$lib/server/services/chat-turn/finalize-steps", () => ({
	nameConversationAfterTurn: vi.fn(),
	persistUserTurnAttachments: mockPersistUserTurnAttachments,
	persistAssistantTurnState: mockPersistAssistantTurnState,
	persistAssistantEvidence: mockPersistAssistantEvidence,
	runPostTurnTasks: mockRunPostTurnTasks,
	recordAssistantTurnAnalytics: mockRecordAssistantTurnAnalytics,
}));

vi.mock("$lib/server/config-store", () => ({
	getConfig: vi.fn(() => ({ contextDiagnosticsDebug: false })),
}));

vi.mock("$lib/server/services/analytics", () => ({
	getConversationCostSummary: vi.fn(async () => ({
		totalCostUsdMicros: 0,
		totalTokens: 0,
	})),
	recordMessageAnalytics: vi.fn(async () => undefined),
}));

vi.mock("$lib/server/services/task-state", () => ({
	getProjectReferenceContext: vi.fn(async () => null),
}));

// Issue 7.5 — finalize.ts's pending-write reconciliation falls back to these
// real store functions (no override param exists on completeStreamTurn,
// unlike the file-production job functions below which are injected
// directly). Mock the module so the stream-completion glue tests below can
// assert on the exact ids/assistantMessageId it stamps, without touching a
// real database.
vi.mock("$lib/server/services/connections/pending-writes", () => ({
	listPendingWritesForConversation: vi.fn(async () => []),
	assignPendingWritesToAssistantMessage: vi.fn(async () => undefined),
}));

const defaultLatestContextTraceSections: LegacyContextTraceSectionInput[] = [
	{
		name: "Project Folder Sibling Context",
		source: "memory",
		body: "Title: Font options",
		inclusionLevel: "legacy_full",
		itemIds: ["conversation:conv-fonts"],
		itemTitles: ["Font options"],
		signalReasons: ["project_folder_sibling:query_match"],
	},
];

function createDeferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason?: unknown) => void;
	const promise = new Promise<T>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

async function flushMicrotasks(): Promise<void> {
	await Promise.resolve();
	await Promise.resolve();
	await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("completeStreamTurn", () => {
	const mockTouchConversation = vi.fn();
	const mockEnqueueChunk = vi.fn();
	const mockCloseDownstream = vi.fn();
	const mockClearStreamBuffer = vi.fn();
	const mockGetStreamBuffer = vi.fn();
	const mockSyncGeneratedFiles = vi.fn();
	const mockGetChatFilesForMsg = vi.fn();
	const mockGetFileProductionJobs = vi.fn();
	const mockAssignFileProductionJobs = vi.fn();
	const mockEstimateTokenCount = vi.fn().mockReturnValue(100);
	const mockGetConversationCostSummary =
		getConversationCostSummary as ReturnType<typeof vi.fn>;
	const mockGetProjectReferenceContext =
		getProjectReferenceContext as ReturnType<typeof vi.fn>;
	const mockListPendingWrites = listPendingWritesForConversation as ReturnType<
		typeof vi.fn
	>;
	const mockAssignPendingWrites =
		assignPendingWritesToAssistantMessage as ReturnType<typeof vi.fn>;

	function getLatestEndPayload(): Record<string, unknown> {
		const endEvent = mockEnqueueChunk.mock.calls
			.flatMap((call: string[]) => decodeUiMessageStreamParts(call[0] ?? ""))
			.find(isDataStreamMetadataEvent);

		expect(endEvent).toBeDefined();
		if (!endEvent) return {};
		return (endEvent.data ?? {}) as Record<string, unknown>;
	}

	function getLatestFinishPayload(): Record<string, unknown> {
		const finishEvent = mockEnqueueChunk.mock.calls
			.flatMap((call: string[]) => decodeUiMessageStreamParts(call[0] ?? ""))
			.find((event) => event !== "[DONE]" && event.type === "finish");

		expect(finishEvent).toBeDefined();
		if (!finishEvent) return {};
		return finishEvent as Record<string, unknown>;
	}

	function getStreamParts(): Array<UiMessageStreamPart | "[DONE]"> {
		return mockEnqueueChunk.mock.calls.flatMap((call: string[]) =>
			decodeUiMessageStreamParts(call[0] ?? ""),
		);
	}

	function expectModelSafeTerminalError() {
		const parts = getStreamParts();
		const errorIndex = parts.findIndex(
			(part) => part !== "[DONE]" && part.type === "data-stream-error",
		);
		expect(errorIndex).toBeGreaterThanOrEqual(0);
		expect(parts.some(isDataStreamMetadataEvent)).toBe(false);
		expect(parts.slice(errorIndex)).toEqual([
			expect.objectContaining({
				type: "data-stream-error",
				transient: true,
				data: expect.objectContaining({
					code: "backend_failure",
					message: expect.any(String),
				}),
			}),
			{ type: "finish", finishReason: "error" },
			"[DONE]",
		]);
	}

	function isDataStreamMetadataEvent(
		event: UiMessageStreamPart | "[DONE]",
	): event is UiMessageStreamPart & {
		type: "data-stream-metadata";
		data: unknown;
	} {
		return event !== "[DONE]" && event.type === "data-stream-metadata";
	}

	const defaultUserMsg = { id: "user-msg-1" };
	const defaultAssistantMsg = { id: "asst-msg-1" };
	const defaultServerTimeline: StreamTimelineTerminalPayload = {
		version: STREAM_TIMELINE_PAYLOAD_VERSION,
		server: {
			[SERVER_STREAM_TIMELINE_MARKS.ROUTE_PARSE]: 1,
			[SERVER_STREAM_TIMELINE_MARKS.PRELUDE]: 8,
			[SERVER_STREAM_TIMELINE_MARKS.MODEL_STREAM_REQUEST]: 35,
			[SERVER_STREAM_TIMELINE_MARKS.FIRST_UPSTREAM_EVENT]: 42,
			[SERVER_STREAM_TIMELINE_MARKS.FIRST_THINKING]: 44,
			[SERVER_STREAM_TIMELINE_MARKS.FIRST_VISIBLE_TOKEN]: 55,
			[SERVER_STREAM_TIMELINE_MARKS.END]: 89,
		},
	};
	const defaultTurnState = {
		activeWorkingSet: [],
		taskState: null,
		contextDebug: null,
		workCapsule: {} as unknown as undefined,
	};

	beforeEach(() => {
		vi.resetAllMocks();
		// The conversation is there, unless a test says it was deleted.
		mockGetConversation.mockResolvedValue({
			id: "conv-1",
			title: "Chat",
			sidebarPinned: false,
			sidebarSortOrder: null,
			createdAt: 1,
			updatedAt: 1,
		});
		mockCreateMessage
			.mockResolvedValueOnce(defaultUserMsg)
			.mockResolvedValueOnce(defaultAssistantMsg);
		mockPersistUserTurnAttachments.mockResolvedValue(undefined);
		mockPersistAssistantTurnState.mockResolvedValue(defaultTurnState);
		mockPersistAssistantEvidence.mockResolvedValue(undefined);
		mockRunPostTurnTasks.mockResolvedValue(undefined);
		mockResolveTurnReplyLanguage.mockResolvedValue({
			language: "en",
			reply: "en",
			via: "model",
		});
		mockRecordAssistantTurnAnalytics.mockResolvedValue(undefined);
		mockTouchConversation.mockResolvedValue(undefined);
		mockGetStreamBuffer.mockReturnValue(null);
		mockSyncGeneratedFiles.mockResolvedValue(undefined);
		mockGetChatFilesForMsg.mockResolvedValue([]);
		mockListPendingWrites.mockResolvedValue([]);
		mockAssignPendingWrites.mockResolvedValue(undefined);
		mockGetFileProductionJobs.mockResolvedValue([]);
		mockAssignFileProductionJobs.mockResolvedValue(undefined);
		mockEnqueueChunk.mockReturnValue(true);
		mockEstimateTokenCount.mockReturnValue(100);
		mockGetConversationCostSummary.mockResolvedValue({
			totalCostUsdMicros: 0,
			totalTokens: 0,
		});
		mockGetProjectReferenceContext.mockResolvedValue(null);
		mockRecordCompletedTurnContextUsage.mockImplementation(
			async (params: { contextStatus: unknown }) => params.contextStatus,
		);
		// Default: the question of a paused reply is stamped (only those turns ask).
		mockStampAskQuestion.mockResolvedValue(true);
		// Default: the question a resume answers is settled and its answer written.
		mockSettleAskQuestion.mockResolvedValue({ id: "q-1" });
		mockUpdateAssistantToolCallResult.mockResolvedValue(true);
		// Default: no follow-ups (mirrors the control model degrading silently
		// on any skip/failure) — individual tests below override this to assert
		// the emit/persist path.
		mockGenerateFollowUpSuggestions.mockResolvedValue(null);
		// Default: an empty prior-turn window (a first turn) — the follow-up
		// tests below override this to assert the history hand-off.
		mockListMessageWindow.mockResolvedValue({
			messages: [],
			hasMoreBefore: false,
		});
	});

	it("records the completed turn's prompt usage and carries the refreshed context status to finalize and the terminal metadata", async () => {
		const preparedStatus = {
			conversationId: "conv-1",
			userId: "user-1",
			estimatedTokens: 4_000,
			promptTokens: 4_000,
			promptTokensSource: "estimated" as const,
			maxContextTokens: 200_000,
			thresholdTokens: 160_000,
			targetTokens: 180_000,
			compactionApplied: false,
			compactionMode: "none" as const,
			routingStage: "deterministic" as const,
			routingConfidence: 1,
			verificationStatus: "skipped" as const,
			layersUsed: [],
			workingSetCount: 0,
			workingSetArtifactIds: [],
			workingSetApplied: false,
			taskStateApplied: false,
			promptArtifactCount: 0,
			recentTurnCount: 2,
			summary: null,
			updatedAt: 1,
		};
		const refreshedStatus = {
			...preparedStatus,
			promptTokens: 12_345,
			promptTokensSource: "provider" as const,
		};
		mockRecordCompletedTurnContextUsage.mockResolvedValue(refreshedStatus);
		const providerUsage = {
			promptTokens: 20_000,
			lastStepPromptTokens: 12_345,
			completionTokens: 300,
			source: "provider" as const,
		};

		await completeStreamTurn({
			...defaultParams,
			preparedContext: {
				contextStatus: preparedStatus,
				taskState: null,
				contextDebug: null,
				contextTraceSections: defaultLatestContextTraceSections,
				estimatedPromptTokens: 9_000,
			},
			latestProviderUsage: providerUsage,
		});

		expect(mockRecordCompletedTurnContextUsage).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			contextStatus: preparedStatus,
			providerUsage,
			estimatedPromptTokens: 9_000,
			logPrefix: "[CHAT_STREAM]",
		});
		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({ contextStatus: refreshedStatus }),
		);
		expect(getLatestEndPayload()).toEqual(
			expect.objectContaining({ contextStatus: refreshedStatus }),
		);
	});

	it("omits contextStatus from the terminal metadata when the turn never had one", async () => {
		await completeStreamTurn(defaultParams);

		expect(getLatestEndPayload()).not.toHaveProperty("contextStatus");
	});

	const defaultParams = {
		wasStopped: false,
		conversationId: "conv-1",
		streamId: "stream-1",
		modelId: "model-1",
		modelDisplayName: "Model One",
		userId: "user-1",
		normalizedMessage: "user message",
		upstreamMessage: "upstream message",
		skipPersistUserMessage: false,
		isReconnect: false,
		thinkingContent: "<thinking>reason</thinking>",
		fullResponse: "response text",
		toolCallRecords: [],
		skillControlEnvelopePayloads: [],
		serverSegments: [],
		attachmentIds: ["att-1"],
		activeDocumentArtifactId: "doc-1",
		requestStartTime: Date.now() - 5000,
		preparedContext: {
			contextStatus: null,
			taskState: null,
			contextDebug: null,
			contextTraceSections: defaultLatestContextTraceSections,
		},
		latestProviderUsage: null,
		serverTimeline: defaultServerTimeline,
		touchConversation: mockTouchConversation,
		enqueueChunk: mockEnqueueChunk,
		closeDownstream: mockCloseDownstream,
		clearStreamBuffer: mockClearStreamBuffer,
		getStreamBuffer: mockGetStreamBuffer,
		syncGeneratedFilesToMemory: mockSyncGeneratedFiles,
		getChatFilesForAssistantMessage: mockGetChatFilesForMsg,
		getFileProductionJobs: mockGetFileProductionJobs,
		assignFileProductionJobsToAssistantMessage: mockAssignFileProductionJobs,
		estimateTokenCount: mockEstimateTokenCount,
	};

	it.each([
		{ end: "answered", recovery: "none" as const },
		{ end: "recovered", recovery: "answered" as const },
		{
			end: "no_final_answer",
			recovery: "failed" as const,
			noFinalAnswer: true,
		},
		{
			end: "paused",
			recovery: "none" as const,
			askPause: { questionId: "question-1", capture: {} as AskResumeCapture },
			noFinalAnswer: true,
		},
		{
			end: "stopped",
			recovery: "answered" as const,
			wasStopped: true,
			noFinalAnswer: true,
			askPause: { questionId: "question-1", capture: {} as AskResumeCapture },
		},
	])(
		"stores the $end completion privately and logs exact content-free fields",
		async ({ end, ...facts }) => {
			const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
			await completeStreamTurn({
				...defaultParams,
				...facts,
				upstreamFinishReason: "length",
				stepCount: 3,
				lastStepOutputTokens: 7,
				visibleCharsAfterLastToolCall: 9,
				strippedVisibleChars: 4,
				droppedToolCalls: 1,
			});
			const saved = mockCreateMessage.mock.calls.find(
				(call) => call[1] === "assistant",
			)?.[5];
			expect(saved).toMatchObject({
				completion: {
					end,
					finish: "length",
					steps: 3,
					lastStepOutputTokens: 7,
					charsAfterLastToolCall: 9,
					strippedChars: 4,
					recovery: facts.recovery,
					droppedToolCalls: 1,
				},
			});
			expect(getLatestEndPayload()).not.toHaveProperty("completion");
			expect(
				log.mock.calls.filter(([line]) =>
					String(line).startsWith("[TURN_END]"),
				),
			).toEqual([
				[
					`[TURN_END] end=${end} finish=length steps=3 lastStepOut=7 afterLastTool=9 stripped=4 recovery=${facts.recovery} dropped=1 model=model-1`,
				],
			]);
			log.mockRestore();
		},
	);

	it("stores unknown original stream facts as null", async () => {
		await completeStreamTurn({
			...defaultParams,
			streamClosedWithoutFinish: true,
		});
		const saved = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		)?.[5];
		expect(saved).toMatchObject({
			completion: {
				finish: null,
				steps: null,
				lastStepOutputTokens: null,
				droppedToolCalls: null,
			},
		});
	});

	const artifact = (id: string, name: string): ArtifactSummary => ({
		id,
		type: "source_document",
		retrievalClass: "durable",
		name,
		mimeType: "text/plain",
		sizeBytes: 12,
		conversationId: "conv-1",
		summary: null,
		createdAt: 1,
		updatedAt: 2,
	});

	function makeChatMessage(
		id: string,
		role: ChatMessage["role"],
		content: string,
	): ChatMessage {
		return {
			id,
			role,
			content,
			timestamp: 1_777_140_000_000,
		};
	}

	const contextDebug = (
		artifactId: string,
		name: string,
	): ContextDebugState => ({
		activeTaskId: "task-1",
		activeTaskObjective: "Use persisted context",
		taskLocked: false,
		routingStage: "evidence_rerank",
		routingConfidence: 0.9,
		verificationStatus: "passed",
		selectedEvidence: [
			{
				artifactId,
				name,
				artifactType: "source_document",
				sourceType: "document",
				role: "selected",
				origin: "system",
				confidence: 0.9,
				reason: "persisted evidence",
			},
		],
		selectedEvidenceBySource: [{ sourceType: "document", count: 1 }],
	});

	const taskState = (taskId: string): TaskState => ({
		taskId,
		userId: "user-1",
		conversationId: "conv-1",
		status: "active",
		objective: "Persisted task",
		confidence: 0.9,
		locked: false,
		lastConfirmedTurnMessageId: null,
		constraints: [],
		factsToPreserve: [],
		decisions: [],
		openQuestions: [],
		activeArtifactIds: [],
		nextSteps: [],
		lastCheckpointAt: null,
		createdAt: 1,
		updatedAt: 2,
	});

	it("creates user and assistant messages", async () => {
		await completeStreamTurn(defaultParams);

		expect(mockCreateMessage).toHaveBeenCalledTimes(2);
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"user",
			"user message",
		);
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"response text",
			"<thinking>reason</thinking>",
			undefined,
			expect.objectContaining({
				evidenceStatus: "pending",
				modelDisplayName: "Model One",
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "standard",
					fallback: false,
					modelId: "model-1",
					modelDisplayName: "Model One",
				},
			}),
		);
	});

	it("persists and emits Depth Metadata for stopped streams that save an assistant message", async () => {
		await completeStreamTurn({
			...defaultParams,
			wasStopped: true,
			reasoningDepth: "quick",
			fullResponse: "partial answer",
			thinkingContent: "",
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"partial answer",
			undefined,
			undefined,
			expect.objectContaining({
				wasStopped: true,
				depthMetadata: {
					requested: "quick",
					appliedProfile: "off",
					fallback: false,
					modelId: "model-1",
					modelDisplayName: "Model One",
				},
			}),
		);
		expect(getLatestEndPayload()).toMatchObject({
			assistantMessageId: "asst-msg-1",
			depthMetadata: {
				requested: "quick",
				appliedProfile: "off",
				fallback: false,
				modelId: "model-1",
				modelDisplayName: "Model One",
			},
		});
	});

	it("persists and emits classifier-resolved Auto Depth Metadata for completed streams", async () => {
		await completeStreamTurn({
			...defaultParams,
			modelId: "provider:local:model-a",
			modelDisplayName: "Provider Model A",
			depthMetadata: {
				requested: "thorough",
				appliedProfile: "extended",
				fallback: false,
				classifierSource: "control_model",
				modelId: "model1",
				modelDisplayName: "Model One",
			},
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"response text",
			"<thinking>reason</thinking>",
			undefined,
			expect.objectContaining({
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "extended",
					fallback: false,
					classifierSource: "control_model",
					modelId: "provider:local:model-a",
					modelDisplayName: "Provider Model A",
				},
			}),
		);
		expect(getLatestEndPayload()).toMatchObject({
			assistantMessageId: "asst-msg-1",
			depthMetadata: {
				requested: "thorough",
				appliedProfile: "extended",
				fallback: false,
				classifierSource: "control_model",
				modelId: "provider:local:model-a",
				modelDisplayName: "Provider Model A",
			},
		});
	});

	it("emits a model-safe stream error when assistant persistence fails before a stable assistant id", async () => {
		mockCreateMessage
			.mockReset()
			.mockResolvedValueOnce({ id: "user-msg-1" })
			.mockRejectedValueOnce(new Error("assistant persistence offline"));

		await completeStreamTurn({
			...defaultParams,
			reasoningDepth: "thorough",
		});

		expectModelSafeTerminalError();
	});

	it("emits a model-safe stream error when required user persistence fails before a stable user id", async () => {
		mockCreateMessage
			.mockReset()
			.mockRejectedValueOnce(new Error("user persistence offline"))
			.mockResolvedValueOnce({ id: "asst-msg-1" });

		await completeStreamTurn(defaultParams);

		expectModelSafeTerminalError();
	});

	// Deleting a chat stops a reply that is still streaming into it
	// (cleanup/conversation-cleanup.ts), and the stopped turn ends while the
	// delete is still running. The turn then finds nothing to save its answer
	// into, and what the browser is told must not be an error: an open chat stays
	// mounted until the whole delete is answered, so the person would watch a
	// "something went wrong" appear on the chat they just deleted.
	describe("a stop that deleting the conversation asked for", () => {
		let streamController: AbortController;
		let consoleInfo: ReturnType<typeof vi.spyOn>;
		let consoleError: ReturnType<typeof vi.spyOn>;

		const askForTheStop = () => {
			registerActiveChatStream({
				streamId: "stream-1",
				userId: "user-1",
				conversationId: "conv-1",
				controller: streamController,
			});
			requestActiveChatStreamStop({ streamId: "stream-1", userId: "user-1" });
		};

		beforeEach(() => {
			streamController = new AbortController();
			consoleInfo = vi.spyOn(console, "info").mockImplementation(() => {});
			consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
		});

		afterEach(() => {
			unregisterActiveChatStream("stream-1", streamController);
			consoleInfo.mockRestore();
			consoleError.mockRestore();
		});

		// The ending a stopped turn has, for a turn that saved nothing: it says it
		// was stopped, carries no message id (there is none), then finish and
		// [DONE], so the browser ends the turn the way it ends one the person
		// stopped: no error, no recovery, no reconnect.
		function expectQuietStoppedEnding() {
			const parts = getStreamParts();
			expect(
				parts.some(
					(part) =>
						part !== "[DONE]" &&
						(part.type === "data-stream-error" || part.type === "error"),
				),
			).toBe(false);
			const metadata = parts.filter(isDataStreamMetadataEvent);
			expect(metadata).toHaveLength(1);
			expect(metadata[0].data).toEqual({ wasStopped: true });
			expect(parts.slice(-2)).toEqual([
				{ type: "finish", finishReason: "stop" },
				"[DONE]",
			]);
			expect(mockCloseDownstream).toHaveBeenCalledOnce();
			// A reader that reconnected to this run must be sent the ending before
			// the buffer it listens on is cleared (stream-reconnect.ts).
			expect(mockClearStreamBuffer).toHaveBeenCalledWith("stream-1");
			const lastFrameOrder = Math.max(
				...mockEnqueueChunk.mock.invocationCallOrder,
			);
			expect(mockClearStreamBuffer.mock.invocationCallOrder[0]).toBeGreaterThan(
				lastFrameOrder,
			);
		}

		function expectNothingWasSaved() {
			expect(mockCreateMessage).not.toHaveBeenCalled();
			expect(mockPersistAssistantTurnState).not.toHaveBeenCalled();
			expect(mockPersistAssistantEvidence).not.toHaveBeenCalled();
			expect(mockRunPostTurnTasks).not.toHaveBeenCalled();
			expect(mockTouchConversation).not.toHaveBeenCalled();
		}

		it("ends the stream as a stop, with no error, when the conversation is already gone", async () => {
			askForTheStop();
			mockGetConversation.mockResolvedValue(null);

			await completeStreamTurn({ ...defaultParams, wasStopped: true });

			expectQuietStoppedEnding();
			expect(mockGetConversation).toHaveBeenCalledWith("user-1", "conv-1");
			// Nothing is saved, no model is asked about the language of a reply no
			// one will read, and no post-turn work starts for a deleted chat.
			expectNothingWasSaved();
			expect(mockResolveTurnReplyLanguage).not.toHaveBeenCalled();
			expect(mockRecordCompletedTurnContextUsage).not.toHaveBeenCalled();
			// One line, and not an error: a deleted chat is no failure.
			expect(consoleInfo).toHaveBeenCalledOnce();
			expect(consoleInfo).toHaveBeenCalledWith(
				expect.stringContaining("[CHAT_STREAM]"),
				expect.objectContaining({
					conversationId: "conv-1",
					streamId: "stream-1",
				}),
			);
			expect(consoleError).not.toHaveBeenCalled();
		});

		it("ends the stream as a stop when the conversation goes while the stopped turn is being saved", async () => {
			askForTheStop();
			// There when the turn ends, gone by the time it saves: the saves fail.
			mockGetConversation
				.mockResolvedValueOnce({ id: "conv-1" })
				.mockResolvedValue(null);
			mockCreateMessage
				.mockReset()
				.mockRejectedValue(new Error("FOREIGN KEY constraint failed"));

			await completeStreamTurn({
				...defaultParams,
				wasStopped: true,
				fullResponse: "partial answer",
			});

			expectQuietStoppedEnding();
			expect(consoleError).not.toHaveBeenCalled();
			expect(mockRunPostTurnTasks).not.toHaveBeenCalled();
		});

		it("ends the stream as a stop when the stop came after the turn had already completed", async () => {
			askForTheStop();
			mockGetConversation.mockResolvedValue(null);

			// The reply was complete when the stop was asked for, so the turn was not
			// marked stopped; the chat is gone all the same.
			await completeStreamTurn({ ...defaultParams, wasStopped: false });

			expectQuietStoppedEnding();
			expectNothingWasSaved();
		});

		it("still saves and reports a stopped turn whose conversation is there", async () => {
			askForTheStop();

			await completeStreamTurn({ ...defaultParams, wasStopped: true });

			expect(getLatestEndPayload()).toMatchObject({
				wasStopped: true,
				assistantMessageId: "asst-msg-1",
			});
			expect(mockCreateMessage).toHaveBeenCalledTimes(2);
		});

		it("still reports a failure when the conversation is there", async () => {
			askForTheStop();
			mockCreateMessage
				.mockReset()
				.mockResolvedValueOnce({ id: "user-msg-1" })
				.mockRejectedValueOnce(new Error("assistant persistence offline"));

			await completeStreamTurn({ ...defaultParams, wasStopped: true });

			expectModelSafeTerminalError();
		});

		it("still reports a failure when it cannot tell whether the conversation is there", async () => {
			askForTheStop();
			mockGetConversation.mockRejectedValue(new Error("database is locked"));
			mockCreateMessage
				.mockReset()
				.mockRejectedValue(new Error("database is locked"));

			await completeStreamTurn({ ...defaultParams, wasStopped: true });

			expectModelSafeTerminalError();
		});

		it("never reads the conversation, and still reports a failure, for a turn nobody stopped", async () => {
			mockGetConversation.mockResolvedValue(null);
			mockCreateMessage
				.mockReset()
				.mockResolvedValueOnce({ id: "user-msg-1" })
				.mockRejectedValueOnce(new Error("assistant persistence offline"));

			await completeStreamTurn({ ...defaultParams, wasStopped: false });

			expectModelSafeTerminalError();
			expect(mockGetConversation).not.toHaveBeenCalled();
		});
	});

	// E1 — truncation/content-filter notices no longer become English
	// sentences concatenated into the persisted message body; they ride as
	// stable `completionWarningCodes` on the stream-metadata payload instead.
	it("leaves the message body untouched and reports a stable code for a truncated (length) finish", async () => {
		await completeStreamTurn({
			...defaultParams,
			upstreamFinishReason: "length",
			upstreamRawFinishReason: "max_tokens",
		});

		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[2]).toBe("response text");
		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantResponse: "response text",
			}),
		);
		expect(mockEnqueueChunk).not.toHaveBeenCalledWith(
			expect.stringContaining("Note:"),
		);
		expect(getLatestEndPayload()).toMatchObject({
			completionWarningCodes: ["output_truncated"],
			upstreamFinishReason: "length",
			upstreamRawFinishReason: "max_tokens",
		});
		expect(getLatestFinishPayload()).toMatchObject({
			type: "finish",
			finishReason: "length",
		});
	});

	// P3b (ADR-0056) — the durable Interim Thought Step rail rides
	// assistantMetadata.thoughtSteps, mirroring how depthMetadata/
	// completionWarningCodes already ride the same object.
	it("persists the accumulated thoughtSteps into the assistant message's metadata", async () => {
		const thoughtSteps = [
			{
				id: "step-1",
				source: "classified" as const,
				activityClass: "understanding-request",
				impliesExternalAction: false,
				anchor: { start: 0, end: 12 },
				// Amendment (2026-08-16) to ADR-0056 — the entity-grounded summary
				// rides the same object; proves it survives this layer too.
				summary: "Understanding what is being asked",
				createdAt: 1000,
			},
		];

		await completeStreamTurn({ ...defaultParams, thoughtSteps });

		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[5]).toMatchObject({ thoughtSteps });
	});

	it("omits thoughtSteps entirely from persisted metadata when none were accumulated", async () => {
		await completeStreamTurn({ ...defaultParams, thoughtSteps: [] });

		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[5]).not.toHaveProperty("thoughtSteps");
	});

	// Which instruction scopes shaped the turn comes from the prepared-context
	// snapshot the orchestrator carried across — the record has to match the
	// sections the model actually got, so it is never re-read here.
	it("persists the applied instruction scopes into the assistant message's metadata", async () => {
		await completeStreamTurn({
			...defaultParams,
			preparedContext: {
				...defaultParams.preparedContext,
				instructionsApplied: { personal: true, projectId: "project-1" },
			},
		});

		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[5]).toMatchObject({
			instructionsApplied: { personal: true, projectId: "project-1" },
		});
	});

	// The pictures a user message carried beside its uploads come from the same
	// snapshot, and ride the USER message's metadata (the assistant's has no use
	// for them).
	it("persists the pictures the user message carried into that message's metadata", async () => {
		const userPictures = {
			refs: [{ imageFileId: "file-1", number: 1, name: "Rug" }],
			open: null,
			marks: null,
		};

		await completeStreamTurn({
			...defaultParams,
			preparedContext: { ...defaultParams.preparedContext, userPictures },
		});

		const userCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "user",
		);
		expect(userCall?.[5]).toEqual({ pictures: userPictures });
		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[5]).not.toHaveProperty("pictures");
	});

	it("sends the same personal-data restriction as the saved reply", async () => {
		await completeStreamTurn({
			...defaultParams,
			completionTurn: {
				personalDataWithheld: true,
				getSnapshot: () => null,
				finish: async () => {},
			},
		});
		expect(getLatestEndPayload()).toHaveProperty("personalDataWithheld", true);
	});

	it("omits instructionsApplied from persisted metadata when no scope applied", async () => {
		await completeStreamTurn(defaultParams);

		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[5]).not.toHaveProperty("instructionsApplied");
	});

	// P3d (ADR-0056) — thoughtSteps must also ride the terminal
	// data-stream-metadata payload (not just persisted assistantMetadata),
	// mirroring completionWarningCodes just above, so a client that just
	// finished the turn has the completed step-rail without a reload.
	it("carries thoughtSteps onto the terminal data-stream-metadata payload", async () => {
		const thoughtSteps = [
			{
				id: "step-1",
				source: "classified" as const,
				activityClass: "understanding-request",
				impliesExternalAction: false,
				anchor: { start: 0, end: 12 },
				// Amendment (2026-08-16) to ADR-0056 — proves the summary rides the
				// terminal payload too, not just persisted assistantMetadata above.
				summary: "Understanding what is being asked",
				createdAt: 1000,
			},
		];

		await completeStreamTurn({ ...defaultParams, thoughtSteps });

		expect(getLatestEndPayload()).toMatchObject({ thoughtSteps });
	});

	it("omits thoughtSteps entirely from the terminal payload when none were accumulated", async () => {
		await completeStreamTurn({ ...defaultParams, thoughtSteps: [] });

		expect(getLatestEndPayload()).not.toHaveProperty("thoughtSteps");
	});

	// Slice F — the row is a decision to make now (the model has just said in
	// prose that it offered a standing instruction), so the offers ride the
	// terminal payload too, read off the same records finalize persists them
	// from. Without this the user reads "Offered as a standing instruction" and
	// finds no row until a reload.
	it("carries instructionSuggestions onto the terminal data-stream-metadata payload", async () => {
		const suggestion: InstructionSuggestion = {
			id: "suggestion-1",
			status: "pending",
			text: "Start every summary with the heading Next Steps.",
			scope: { kind: "personal" },
			createdAt: 1_770_000_000_000,
		};

		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "suggest_instruction",
					input: {},
					status: "done",
					instructionSuggestion: suggestion,
				},
			],
		});

		expect(getLatestEndPayload()).toMatchObject({
			instructionSuggestions: [suggestion],
		});
	});

	it("omits instructionSuggestions entirely from the terminal payload when the turn offered none", async () => {
		await completeStreamTurn(defaultParams);

		expect(getLatestEndPayload()).not.toHaveProperty("instructionSuggestions");
	});

	// A turn asks once. When the model drafts a skill, the Skill Draft Card is
	// the thing to review: the same turn's standing-instruction offer must not
	// ride the terminal frame beside it, and the card itself has to be on screen
	// in the session that produced it (not only after a reload).
	it("carries the skill draft card and no instruction offer when the turn drafts a skill", async () => {
		const suggestion: InstructionSuggestion = {
			id: "suggestion-1",
			status: "pending",
			text: "Start every summary with the heading Next Steps.",
			scope: { kind: "personal" },
			createdAt: 1_770_000_000_000,
		};

		await completeStreamTurn({
			...defaultParams,
			fullResponse: "I drafted a skill for this.",
			skillControlEnvelopePayloads: [
				JSON.stringify({
					version: 1,
					operations: [
						{
							operationId: "stream-draft-1",
							kind: "skill_draft",
							draft: {
								id: "draft-1",
								displayName: "Meeting Notes Skill",
								description: "Summarizes meeting notes.",
								instructions: "Summarize the meeting notes concisely.",
								activationExamples: [],
								durationPolicy: "next_message",
								questionPolicy: "none",
								notesPolicy: "none",
								sourceScope: "selected_sources_only",
							},
						},
					],
				}),
			],
			toolCallRecords: [
				{
					name: "suggest_instruction",
					input: {},
					status: "done",
					instructionSuggestion: suggestion,
				},
			],
		});

		const payload = getLatestEndPayload();
		expect(payload).toMatchObject({
			skillDrafts: [expect.objectContaining({ id: "draft-1" })],
		});
		expect(payload).not.toHaveProperty("instructionSuggestions");
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"I drafted a skill for this.",
			"<thinking>reason</thinking>",
			undefined,
			expect.not.objectContaining({
				instructionSuggestions: expect.anything(),
			}),
		);
	});

	it("leaves the message body untouched and reports a stable code when the stream closed without finish", async () => {
		await completeStreamTurn({
			...defaultParams,
			streamClosedWithoutFinish: true,
		});

		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[2]).toBe("response text");
		expect(getLatestEndPayload()).toMatchObject({
			completionWarningCodes: ["stream_closed_without_finish"],
			streamClosedWithoutFinish: true,
			serverTimeline: defaultServerTimeline,
		});
		expect(getLatestFinishPayload()).toMatchObject({
			type: "finish",
			finishReason: "error",
		});
	});

	// A turn whose model stopped before it wrote its answer (stream-terminal.ts
	// decides that, and hands it over as `noFinalAnswer`) is saved as it is, with
	// the words it wrote, and carries a notice: not an error, and not silent.
	describe("a turn that ended without its final answer", () => {
		const preamble = "I'll calculate the costs.";

		function savedAssistantMetadata(): Record<string, unknown> {
			const assistantCall = mockCreateMessage.mock.calls.find(
				(call) => call[1] === "assistant",
			);
			return (assistantCall?.[5] ?? {}) as Record<string, unknown>;
		}

		it("keeps the words and reports no_final_answer on the terminal frame and in the saved metadata", async () => {
			await completeStreamTurn({
				...defaultParams,
				fullResponse: preamble,
				noFinalAnswer: true,
			});

			const assistantCall = mockCreateMessage.mock.calls.find(
				(call) => call[1] === "assistant",
			);
			expect(assistantCall?.[2]).toBe(preamble);
			expect(getLatestEndPayload()).toMatchObject({
				completionWarningCodes: ["no_final_answer"],
			});
			expect(savedAssistantMetadata()).toMatchObject({
				completionWarningCodes: ["no_final_answer"],
			});
			expect(
				getStreamParts().some(
					(part) => part !== "[DONE]" && part.type === "data-stream-error",
				),
			).toBe(false);
		});

		it("asks for no follow-up chips, so a turn that has no answer offers no next message", async () => {
			mockGenerateFollowUpSuggestions.mockResolvedValue([
				"What about the sequel?",
				"Any other examples?",
			]);

			await completeStreamTurn({
				...defaultParams,
				fullResponse: preamble,
				noFinalAnswer: true,
			});

			expect(mockGenerateFollowUpSuggestions).not.toHaveBeenCalled();
			expect(getLatestEndPayload()).not.toHaveProperty("followUps");
			expect(savedAssistantMetadata()).not.toHaveProperty("followUps");
		});

		it("lists it after the code of how the stream finished", async () => {
			await completeStreamTurn({
				...defaultParams,
				fullResponse: preamble,
				noFinalAnswer: true,
				upstreamFinishReason: "length",
				upstreamRawFinishReason: "max_tokens",
			});

			expect(getLatestEndPayload().completionWarningCodes).toEqual([
				"output_truncated",
				"no_final_answer",
			]);
		});

		it("never carries the code on a stopped turn", async () => {
			await completeStreamTurn({
				...defaultParams,
				fullResponse: preamble,
				wasStopped: true,
				noFinalAnswer: true,
			});

			expect(getLatestEndPayload()).not.toHaveProperty(
				"completionWarningCodes",
			);
			expect(savedAssistantMetadata()).not.toHaveProperty(
				"completionWarningCodes",
			);
		});

		it("carries no code, and asks for chips as before, when the turn had its answer", async () => {
			mockGenerateFollowUpSuggestions.mockResolvedValue([
				"Any other examples?",
			]);

			await completeStreamTurn({ ...defaultParams, noFinalAnswer: false });

			expect(getLatestEndPayload()).not.toHaveProperty(
				"completionWarningCodes",
			);
			expect(mockGenerateFollowUpSuggestions).toHaveBeenCalledTimes(1);
			expect(getLatestEndPayload()).toMatchObject({
				followUps: ["Any other examples?"],
			});
		});
	});

	it("persists the user message before the assistant response for the same turn", async () => {
		const persistedRoles: string[] = [];
		let resolveUserMessage: (() => void) | undefined;
		mockCreateMessage
			.mockReset()
			.mockImplementation(
				async (
					_conversationId: string,
					role: "user" | "assistant",
				): Promise<ChatMessage> => {
					if (role === "user") {
						return new Promise((resolve) => {
							resolveUserMessage = () => {
								persistedRoles.push("user");
								resolve(makeChatMessage("user-msg-1", "user", "user message"));
							};
						});
					}

					persistedRoles.push("assistant");
					return makeChatMessage("asst-msg-1", "assistant", "response text");
				},
			);

		const completion = completeStreamTurn({
			...defaultParams,
			attachmentIds: [],
		});
		// Completion awaits a few pre-persist facts (reset generation, prompt
		// usage) before the user-message write starts; wait for that write to
		// be pending rather than assuming a fixed number of microtask ticks.
		for (let tick = 0; tick < 50 && !resolveUserMessage; tick += 1) {
			await Promise.resolve();
		}
		expect(resolveUserMessage).toBeDefined();

		resolveUserMessage?.();
		await completion;

		expect(persistedRoles).toEqual(["user", "assistant"]);
	});

	it("persists Skill Draft metadata parsed from the stream envelope", async () => {
		await completeStreamTurn({
			...defaultParams,
			fullResponse: "I drafted a skill for this.",
			skillControlEnvelopePayloads: [
				JSON.stringify({
					version: 1,
					operations: [
						{
							operationId: "stream-draft-1",
							kind: "skill_draft",
							draft: {
								id: "draft-1",
								displayName: "Meeting Notes Skill",
								description: "Summarizes meeting notes.",
								instructions: "Summarize the meeting notes concisely.",
								activationExamples: [],
								durationPolicy: "next_message",
								questionPolicy: "none",
								notesPolicy: "none",
								sourceScope: "selected_sources_only",
							},
						},
					],
				}),
			],
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"I drafted a skill for this.",
			"<thinking>reason</thinking>",
			undefined,
			expect.objectContaining({
				evidenceStatus: "pending",
				skillDrafts: [
					expect.objectContaining({
						id: "draft-1",
						displayName: "Meeting Notes Skill",
						status: "proposed",
					}),
				],
				skillControl: expect.objectContaining({
					operations: [
						expect.objectContaining({ operationId: "stream-draft-1" }),
					],
				}),
			}),
		);
	});

	it("does not carry skill metadata for stopped streams", async () => {
		await completeStreamTurn({
			...defaultParams,
			wasStopped: true,
			fullResponse: "Partial answer",
			skillControlEnvelopePayloads: [
				JSON.stringify({
					version: 1,
					operations: [
						{
							operationId: "partial-draft",
							kind: "skill_draft",
							draft: {
								id: "draft-2",
								displayName: "Ignored",
								description: "",
								instructions: "Ignored instructions",
								activationExamples: [],
								durationPolicy: "next_message",
								questionPolicy: "none",
								notesPolicy: "none",
								sourceScope: "selected_sources_only",
							},
						},
					],
				}),
			],
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"Partial answer",
			"<thinking>reason</thinking>",
			undefined,
			expect.not.objectContaining({ skillDrafts: expect.anything() }),
		);
	});

	it("persists user turn attachments when attachments exist", async () => {
		await completeStreamTurn(defaultParams);

		expect(mockPersistUserTurnAttachments).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			messageId: "user-msg-1",
			normalizedMessage: "user message",
			attachmentIds: ["att-1"],
		});
	});

	it("skips user message persistence when skipPersistUserMessage is true", async () => {
		await completeStreamTurn({
			...defaultParams,
			skipPersistUserMessage: true,
		});

		expect(mockCreateMessage).toHaveBeenCalledTimes(1);
		expect(mockCreateMessage).not.toHaveBeenCalledWith(
			expect.anything(),
			"user",
			expect.anything(),
		);
	});

	it("persists assistant turn state with analytics", async () => {
		await completeStreamTurn(defaultParams);

		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: "user-1",
				conversationId: "conv-1",
				analytics: expect.objectContaining({
					model: "model-1",
					modelDisplayName: "Model One",
				}),
			}),
		);
	});

	// M1 — server stream-timeline marks threaded from `serverTimeline` into
	// the analytics passed to persistAssistantTurnState. See ADR-0042's
	// amendment: these are SERVER-side marks (ms since turn start), never
	// browser-network-inclusive.
	describe("stream-timeline marks analytics (M1)", () => {
		it("reads firstByteMs/firstThinkingMs/firstTokenMs from the server timeline", async () => {
			await completeStreamTurn(defaultParams);

			expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
				expect.objectContaining({
					analytics: expect.objectContaining({
						firstByteMs: 42, // FIRST_UPSTREAM_EVENT
						firstThinkingMs: 44, // FIRST_THINKING
						firstTokenMs: 55, // FIRST_VISIBLE_TOKEN
					}),
				}),
			);
		});

		it("falls back firstByteMs to MODEL_STREAM_REQUEST when the upstream never produced an event", async () => {
			await completeStreamTurn({
				...defaultParams,
				serverTimeline: {
					version: STREAM_TIMELINE_PAYLOAD_VERSION,
					server: {
						[SERVER_STREAM_TIMELINE_MARKS.MODEL_STREAM_REQUEST]: 35,
						// No FIRST_UPSTREAM_EVENT this time.
					},
				},
			});

			expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
				expect.objectContaining({
					analytics: expect.objectContaining({
						firstByteMs: 35,
						firstThinkingMs: undefined,
						firstTokenMs: undefined,
					}),
				}),
			);
		});

		it("leaves all three marks undefined (never throws) when serverTimeline is absent", async () => {
			await expect(
				completeStreamTurn({
					...defaultParams,
					serverTimeline: undefined,
				}),
			).resolves.toBeUndefined();

			expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
				expect.objectContaining({
					analytics: expect.objectContaining({
						firstByteMs: undefined,
						firstThinkingMs: undefined,
						firstTokenMs: undefined,
					}),
				}),
			);
		});

		it("ADR-0042 invariant: malformed mark values (NaN/negative/non-number) never fail the turn — they degrade to undefined", async () => {
			const malformedServerTimeline = {
				version: STREAM_TIMELINE_PAYLOAD_VERSION,
				server: {
					[SERVER_STREAM_TIMELINE_MARKS.MODEL_STREAM_REQUEST]: Number.NaN,
					[SERVER_STREAM_TIMELINE_MARKS.FIRST_UPSTREAM_EVENT]: -5,
					[SERVER_STREAM_TIMELINE_MARKS.FIRST_THINKING]: "44",
					[SERVER_STREAM_TIMELINE_MARKS.FIRST_VISIBLE_TOKEN]: 55,
				},
			} as unknown as StreamTimelineTerminalPayload;

			await expect(
				completeStreamTurn({
					...defaultParams,
					serverTimeline: malformedServerTimeline,
				}),
			).resolves.toBeUndefined();

			expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
				expect.objectContaining({
					analytics: expect.objectContaining({
						// NaN request duration and a negative upstream-event duration
						// both fail validation, and there is no valid fallback either.
						firstByteMs: undefined,
						// A string where a number is expected fails validation too.
						firstThinkingMs: undefined,
						// A well-formed value still comes through untouched.
						firstTokenMs: 55,
					}),
				}),
			);
		});

		it("records only the marks reached via recordAssistantTurnAnalytics for a stopped stream, without invoking persistAssistantTurnState", async () => {
			await completeStreamTurn({
				...defaultParams,
				wasStopped: true,
				fullResponse: "partial answer",
				serverTimeline: {
					version: STREAM_TIMELINE_PAYLOAD_VERSION,
					server: {
						[SERVER_STREAM_TIMELINE_MARKS.MODEL_STREAM_REQUEST]: 35,
						[SERVER_STREAM_TIMELINE_MARKS.FIRST_UPSTREAM_EVENT]: 40,
						[SERVER_STREAM_TIMELINE_MARKS.FIRST_THINKING]: 61,
						// Stopped before any visible token — no FIRST_VISIBLE_TOKEN mark.
					},
				},
			});

			expect(mockRecordAssistantTurnAnalytics).toHaveBeenCalledWith(
				expect.objectContaining({
					userId: "user-1",
					conversationId: "conv-1",
					analytics: expect.objectContaining({
						firstByteMs: 40,
						firstThinkingMs: 61,
						firstTokenMs: undefined,
					}),
				}),
			);
			expect(mockPersistAssistantTurnState).not.toHaveBeenCalled();
		});
	});

	it("persists assistant evidence after turn state completes", async () => {
		await completeStreamTurn(defaultParams);

		expect(mockPersistAssistantEvidence).toHaveBeenCalledWith(
			expect.objectContaining({
				turnKind: "stream",
				userId: "user-1",
				conversationId: "conv-1",
				assistantMessageId: "asst-msg-1",
				contextTraceSections: [
					expect.objectContaining({
						name: "Project Folder Sibling Context",
						itemIds: ["conversation:conv-fonts"],
					}),
				],
			}),
		);
	});

	it("records source-check metadata when web research citations fail", async () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		const response = "The current price is $799.";

		await completeStreamTurn({
			...defaultParams,
			fullResponse: response,
			toolCallRecords: [
				{
					name: "research_web",
					input: { query: "current price" },
					status: "done",
					sourceType: "web",
					candidates: [
						{
							id: "src-1",
							title: "Official Product",
							url: "https://example.com/product",
							sourceType: "web",
						},
					],
				},
			],
		});

		const noticeCall = mockEnqueueChunk.mock.calls.find((call: string[]) =>
			call[0]?.includes("Source check:"),
		);
		expect(noticeCall).toBeUndefined();
		const assistantCreateCall = mockCreateMessage.mock.calls.find(
			(call: unknown[]) => call[1] === "assistant",
		);
		expect(assistantCreateCall?.[2]).toBe(response);
		expect(assistantCreateCall?.[2]).not.toContain("Official Product");
		expect(assistantCreateCall?.[2]).not.toContain(
			"https://example.com/product",
		);
		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantResponse: response,
			}),
		);
		const evidencePayload = mockPersistAssistantEvidence.mock.calls.at(-1)?.[0];
		expect(evidencePayload?.assistantResponse).toBe(response);
		expect(evidencePayload?.assistantResponse).not.toContain(
			"Official Product",
		);
		expect(evidencePayload?.assistantResponse).not.toContain(
			"https://example.com/product",
		);
		expect(mockPersistAssistantEvidence).toHaveBeenCalledWith(
			expect.objectContaining({
				webCitationAudit: expect.objectContaining({
					status: "missing_citations",
					noticeAppended: false,
				}),
			}),
		);

		warnSpy.mockRestore();
	});

	it("auto-repairs a same-host unsupported citation before persisting the assistant message", async () => {
		const response = "See [wrong page](https://example.com/product/old).";

		await completeStreamTurn({
			...defaultParams,
			fullResponse: response,
			toolCallRecords: [
				{
					name: "research_web",
					input: { query: "current price" },
					status: "done",
					sourceType: "web",
					candidates: [
						{
							id: "src-1",
							title: "Official Product",
							url: "https://example.com/product",
							sourceType: "web",
						},
					],
				},
			],
		});

		const repairedText = "See [wrong page](https://example.com/product).";
		const assistantCreateCall = mockCreateMessage.mock.calls.find(
			(call: unknown[]) => call[1] === "assistant",
		);
		// The repaired text — not the raw model output — is what gets
		// persisted.
		expect(assistantCreateCall?.[2]).toBe(repairedText);
		const assistantMetadata = assistantCreateCall?.[5] as
			| Record<string, unknown>
			| undefined;
		expect(assistantMetadata?.citationAudit).toEqual({
			cited: 1,
			verified: 0,
			repaired: 1,
			stripped: 0,
		});

		const evidencePayload = mockPersistAssistantEvidence.mock.calls.at(-1)?.[0];
		expect(evidencePayload?.assistantResponse).toBe(repairedText);
		expect(mockPersistAssistantEvidence).toHaveBeenCalledWith(
			expect.objectContaining({
				webCitationAudit: expect.objectContaining({ status: "passed" }),
			}),
		);
	});

	// Finding 4 — the raw text was already streamed as text-delta frames, so
	// the terminal frame carries the repaired persisted text for the client
	// to swap in; additive and emitted ONLY when the repair changed it.
	it("carries the repaired text as finalContent on the terminal frame", async () => {
		await completeStreamTurn({
			...defaultParams,
			fullResponse: "See [wrong page](https://example.com/product/old).",
			toolCallRecords: [
				{
					name: "research_web",
					input: { query: "current price" },
					status: "done",
					sourceType: "web",
					candidates: [
						{
							id: "src-1",
							title: "Official Product",
							url: "https://example.com/product",
							sourceType: "web",
						},
					],
				},
			],
		});

		expect(getLatestEndPayload()).toEqual(
			expect.objectContaining({
				finalContent: "See [wrong page](https://example.com/product).",
			}),
		);
	});

	it("omits finalContent from the terminal frame when the citation repair changed nothing", async () => {
		await completeStreamTurn({
			...defaultParams,
			fullResponse: "See [official page](https://example.com/product).",
			toolCallRecords: [
				{
					name: "research_web",
					input: { query: "current price" },
					status: "done",
					sourceType: "web",
					candidates: [
						{
							id: "src-1",
							title: "Official Product",
							url: "https://example.com/product",
							sourceType: "web",
						},
					],
				},
			],
		});

		expect(getLatestEndPayload()).not.toHaveProperty("finalContent");
	});

	it("omits finalContent from the terminal frame when no web tool ran this turn", async () => {
		await completeStreamTurn(defaultParams);

		expect(getLatestEndPayload()).not.toHaveProperty("finalContent");
	});

	it("does not stream a source-check notice when the original visible response is empty", async () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

		await completeStreamTurn({
			...defaultParams,
			fullResponse: "",
			toolCallRecords: [
				{
					name: "research_web",
					input: { query: "current price" },
					status: "done",
					sourceType: "web",
					candidates: [
						{
							id: "src-1",
							title: "Official Product",
							url: "https://example.com/product",
							sourceType: "web",
						},
					],
				},
			],
		});

		const partTypes = mockEnqueueChunk.mock.calls
			.flatMap((call: string[]) => decodeUiMessageStreamParts(call[0] ?? ""))
			.map((event) => (event === "[DONE]" ? "[DONE]" : event.type));
		const noticeCall = mockEnqueueChunk.mock.calls.find((call: string[]) =>
			call[0]?.includes("Source check:"),
		);

		expect(noticeCall).toBeUndefined();
		expect(partTypes).not.toContain("text-delta");
		expect(partTypes).toContain("finish");

		warnSpy.mockRestore();
	});

	it("persists source-failure audit metadata when zero-source web research is followed by a citation", async () => {
		const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
		const response =
			"Reuters says this is current: https://www.reuters.com/world/example.";

		await completeStreamTurn({
			...defaultParams,
			fullResponse: response,
			toolCallRecords: [
				{
					name: "research_web",
					input: { query: "current reuters headline" },
					status: "done",
					sourceType: "web",
					candidates: [],
				},
			],
		});

		const noticeCall = mockEnqueueChunk.mock.calls.find((call: string[]) =>
			call[0]?.includes("returned no retrievable sources"),
		);
		expect(noticeCall).toBeUndefined();
		const assistantCreateCall = mockCreateMessage.mock.calls.find(
			(call: unknown[]) => call[1] === "assistant",
		);
		expect(assistantCreateCall?.[2]).toBe(response);
		expect(mockPersistAssistantEvidence).toHaveBeenCalledWith(
			expect.objectContaining({
				webCitationAudit: expect.objectContaining({
					status: "unsupported_citations",
					retrievedSourceCount: 0,
					citedUrlCount: 1,
					unsupportedCitationCount: 1,
					noticeAppended: false,
				}),
			}),
		);

		warnSpy.mockRestore();
	});

	it("runs post-turn tasks after persistence", async () => {
		await completeStreamTurn(defaultParams);

		expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
			expect.objectContaining({
				turnKind: "stream",
				userId: "user-1",
				conversationId: "conv-1",
				maintenanceReason: "chat_stream",
			}),
		);
	});

	it("sends UI stream metadata with the fast receipt payload shape", async () => {
		await completeStreamTurn(defaultParams);

		const data = getLatestEndPayload();
		expect(data).toEqual(
			expect.objectContaining({
				thinkingTokenCount: 100,
				responseTokenCount: 100,
				totalTokenCount: 200,
				wasStopped: false,
				userMessageId: "user-msg-1",
				assistantMessageId: "asst-msg-1",
				modelId: "model-1",
				modelDisplayName: "Model One",
				serverTimeline: defaultServerTimeline,
				generationDurationMs: expect.any(Number),
			}),
		);
		expect(data).not.toHaveProperty("generatedFiles");
		expect(data).not.toHaveProperty("contextCompressionSnapshots");
		const partTypes = mockEnqueueChunk.mock.calls
			.flatMap((call: string[]) => decodeUiMessageStreamParts(call[0] ?? ""))
			.map((event) => (event === "[DONE]" ? "[DONE]" : event.type));
		expect(partTypes).toEqual(
			expect.arrayContaining([
				"text-end",
				"reasoning-end",
				"data-stream-metadata",
				"finish",
				"[DONE]",
			]),
		);
	});

	it("emits terminal receipt before broad post-turn projection resolves", async () => {
		const deferredTurnState = createDeferred<typeof defaultTurnState>();
		mockPersistAssistantTurnState.mockImplementationOnce(
			async () => deferredTurnState.promise,
		);

		const completion = completeStreamTurn(defaultParams);
		await flushMicrotasks();

		try {
			expect(mockCloseDownstream).toHaveBeenCalledTimes(1);
			const data = getLatestEndPayload();
			expect(data).toEqual(
				expect.objectContaining({
					thinkingTokenCount: 100,
					responseTokenCount: 100,
					totalTokenCount: 200,
					wasStopped: false,
					userMessageId: "user-msg-1",
					assistantMessageId: "asst-msg-1",
					modelId: "model-1",
					modelDisplayName: "Model One",
					serverTimeline: defaultServerTimeline,
					generationDurationMs: expect.any(Number),
				}),
			);
			expect(data).not.toHaveProperty("generatedFiles");
			expect(data).not.toHaveProperty("fileProductionJobs");
			expect(data).not.toHaveProperty("contextCompressionSnapshots");
			expect(data).not.toHaveProperty("totalCostUsdMicros");
			expect(data).not.toHaveProperty("activeWorkingSet");
			expect(data).not.toHaveProperty("taskState");
			expect(data).not.toHaveProperty("contextDebug");
		} finally {
			deferredTurnState.resolve(defaultTurnState);
			await completion.catch(() => undefined);
		}
	});

	it("continues deferred post-turn projection after the terminal receipt closes", async () => {
		const deferredTurnState = createDeferred<typeof defaultTurnState>();
		mockPersistAssistantTurnState.mockImplementationOnce(
			async () => deferredTurnState.promise,
		);

		const completion = completeStreamTurn(defaultParams);
		await flushMicrotasks();

		expect(mockCloseDownstream).toHaveBeenCalledTimes(1);
		expect(mockPersistAssistantEvidence).not.toHaveBeenCalled();
		expect(mockRunPostTurnTasks).not.toHaveBeenCalled();

		deferredTurnState.resolve(defaultTurnState);
		await completion;
		await flushMicrotasks();

		expect(mockPersistAssistantEvidence).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantMessageId: "asst-msg-1",
			}),
		);
		expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantMessageId: "asst-msg-1",
				maintenanceReason: "chat_stream",
			}),
		);
	});

	it("logs deferred projection failures without preventing terminal stream success", async () => {
		const projectionError = new Error("projection offline");
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		mockPersistAssistantTurnState.mockRejectedValueOnce(projectionError);

		try {
			await completeStreamTurn(defaultParams);

			expect(mockCloseDownstream).toHaveBeenCalledTimes(1);
			expect(getLatestEndPayload()).toMatchObject({
				userMessageId: "user-msg-1",
				assistantMessageId: "asst-msg-1",
			});
			expect(getLatestFinishPayload()).toMatchObject({
				type: "finish",
				finishReason: "stop",
			});
			expect(errorSpy).toHaveBeenCalledWith(
				"[STREAM] Deferred post-turn projection failed",
				expect.objectContaining({
					conversationId: "conv-1",
					assistantMessageId: "asst-msg-1",
					error: projectionError,
				}),
			);
		} finally {
			errorSpy.mockRestore();
		}
	});

	it("sends terminal server timeline metadata for stopped streams", async () => {
		await completeStreamTurn({
			...defaultParams,
			wasStopped: true,
			fullResponse: "partial answer",
			thinkingContent: "",
		});

		expect(getLatestEndPayload()).toMatchObject({
			wasStopped: true,
			serverTimeline: defaultServerTimeline,
		});
	});

	it("omits conversation cost totals from fast receipt metadata", async () => {
		mockGetConversationCostSummary.mockResolvedValueOnce({
			totalCostUsdMicros: 420_000,
			totalTokens: 42,
		});

		await completeStreamTurn(defaultParams);

		expect(mockGetConversationCostSummary).not.toHaveBeenCalled();
		expect(getLatestEndPayload()).not.toHaveProperty("totalCostUsdMicros");
		expect(getLatestEndPayload()).not.toHaveProperty("totalTokens");
	});

	it("defers turn-state projection outside fast receipt metadata", async () => {
		const persistedWorkingSet = [
			artifact("artifact-persisted-working", "Persisted working"),
		];
		const attachedArtifacts = [
			artifact("artifact-attached", "Attached source"),
		];
		const persistedContextDebug = contextDebug(
			"artifact-persisted-evidence",
			"Persisted evidence",
		);
		const persistedTaskState = taskState("task-persisted");

		mockPersistUserTurnAttachments.mockResolvedValueOnce(attachedArtifacts);
		mockPersistAssistantTurnState.mockResolvedValueOnce({
			activeWorkingSet: persistedWorkingSet,
			taskState: persistedTaskState,
			contextDebug: persistedContextDebug,
			workCapsule: undefined,
		});

		await completeStreamTurn(defaultParams);

		const data = getLatestEndPayload();

		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantMessageId: "asst-msg-1",
			}),
		);
		expect(mockGetProjectReferenceContext).not.toHaveBeenCalled();
		expect(data).not.toHaveProperty("activeWorkingSet");
		expect(data).not.toHaveProperty("taskState");
		expect(data).not.toHaveProperty("contextDebug");
	});

	it("sets wasStopped to true in the end event when requested", async () => {
		await completeStreamTurn({ ...defaultParams, wasStopped: true });

		const data = getLatestEndPayload();
		expect(data.wasStopped).toBe(true);
	});

	it("persists stopped assistant responses with message metadata", async () => {
		await completeStreamTurn({ ...defaultParams, wasStopped: true });

		expect(mockCreateMessage).toHaveBeenNthCalledWith(
			2,
			"conv-1",
			"assistant",
			"response text",
			"<thinking>reason</thinking>",
			undefined,
			expect.objectContaining({ wasStopped: true }),
		);
		expect(mockPersistAssistantTurnState).not.toHaveBeenCalled();
		expect(mockRunPostTurnTasks).not.toHaveBeenCalled();
	});

	it("persists an assistant placeholder for stopped streams without visible text", async () => {
		await completeStreamTurn({
			...defaultParams,
			wasStopped: true,
			fullResponse: "",
			thinkingContent: "",
		});

		expect(mockCreateMessage).toHaveBeenNthCalledWith(
			1,
			"conv-1",
			"user",
			"user message",
		);
		expect(mockCreateMessage).toHaveBeenNthCalledWith(
			2,
			"conv-1",
			"assistant",
			"Stopped",
			undefined,
			undefined,
			expect.objectContaining({ wasStopped: true }),
		);
		expect(mockPersistAssistantTurnState).not.toHaveBeenCalled();
		expect(mockRunPostTurnTasks).not.toHaveBeenCalled();
		const data = getLatestEndPayload();
		expect(data.assistantMessageId).toBe("asst-msg-1");
	});

	it("touches conversation and clears stream buffer on completion", async () => {
		await completeStreamTurn(defaultParams);

		expect(mockTouchConversation).toHaveBeenCalledWith("user-1", "conv-1");
		expect(mockClearStreamBuffer).toHaveBeenCalledWith("stream-1");
		expect(mockCloseDownstream).toHaveBeenCalled();
	});

	it("handles reconnect by using buffer user message", async () => {
		mockGetStreamBuffer.mockReturnValue({ userMessage: "buffered message" });

		await completeStreamTurn({ ...defaultParams, isReconnect: true });

		expect(mockGetStreamBuffer).toHaveBeenCalledWith({
			streamId: "stream-1",
			userId: "user-1",
			conversationId: "conv-1",
		});
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"user",
			"buffered message",
		);
	});

	it("keeps reconnect file-producing completion aligned with durable generated files", async () => {
		mockGetStreamBuffer.mockReturnValue({ userMessage: "buffered message" });
		mockGetFileProductionJobs.mockResolvedValue([
			{
				id: "job-existing",
				conversationId: "conv-1",
				assistantMessageId: null,
				title: "Existing",
				status: "succeeded",
				createdAt: 1,
				updatedAt: 2,
				files: [{ id: "gf-existing" }],
				warnings: [],
			},
			{
				id: "job-new",
				conversationId: "conv-1",
				assistantMessageId: "asst-msg-1",
				title: "Reconnect output",
				status: "succeeded",
				createdAt: 3,
				updatedAt: 4,
				files: [
					{
						id: "gf-new",
						filename: "reconnect-output.pdf",
						mimeType: "application/pdf",
						sizeBytes: 456,
						downloadUrl: "/api/chat/files/gf-new/download",
						previewUrl: "/api/chat/files/gf-new/preview",
					},
				],
				warnings: [],
			},
		]);
		mockGetChatFilesForMsg.mockResolvedValue([
			{
				id: "gf-new",
				conversationId: "conv-1",
				assistantMessageId: "asst-msg-1",
				artifactId: "artifact-generated",
				documentFamilyId: null,
				documentFamilyStatus: null,
				documentLabel: null,
				documentRole: null,
				versionNumber: null,
				originConversationId: null,
				originAssistantMessageId: null,
				sourceChatFileId: null,
				userId: "user-1",
				filename: "reconnect-output.pdf",
				mimeType: "application/pdf",
				sizeBytes: 456,
				storagePath: "private/conv-1/gf-new.pdf",
				createdAt: 1_777_140_200,
			},
		]);

		await completeStreamTurn({
			...defaultParams,
			isReconnect: true,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"user",
			"buffered message",
		);
		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
		const data = getLatestEndPayload();
		expect(data).not.toHaveProperty("generatedFiles");
		expect(data).not.toHaveProperty("fileProductionJobs");
	});

	it("attaches produce_file jobs for completed streams with empty visible text", async () => {
		mockGetFileProductionJobs.mockResolvedValue([
			{ id: "job-new", files: [{ id: "gf-new" }] },
		]);
		mockGetChatFilesForMsg.mockResolvedValue([
			{
				id: "gf-new",
				conversationId: "conv-1",
				assistantMessageId: "asst-msg-1",
				artifactId: "artifact-generated",
				documentFamilyId: "family-1",
				documentFamilyStatus: "active",
				documentLabel: "Output",
				documentRole: "primary",
				versionNumber: 2,
				originConversationId: "conv-1",
				originAssistantMessageId: "asst-msg-1",
				sourceChatFileId: null,
				userId: "user-1",
				filename: "output.txt",
				mimeType: "text/plain",
				sizeBytes: 123,
				storagePath: "private/conv-1/gf-new.txt",
				createdAt: 1_777_140_100,
			},
		]);

		await completeStreamTurn({
			...defaultParams,
			fullResponse: "",
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"",
			"<thinking>reason</thinking>",
			undefined,
			expect.objectContaining({ evidenceStatus: "pending" }),
		);
		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantMessageId: "asst-msg-1",
				assistantResponse: "",
			}),
		);
		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
		const data = getLatestEndPayload();
		expect(data.assistantMessageId).toBe("asst-msg-1");
		expect(data).not.toHaveProperty("generatedFiles");
		expect(data).not.toHaveProperty("fileProductionJobs");
	});

	// E1 — the "file production failed" notice used to be an English sentence
	// baked into the persisted message body. It is now a stable
	// `completionWarningCodes` entry; the message body is left untouched.
	it("attaches failed produce_file jobs and reports a stable code, leaving the message body untouched", async () => {
		mockGetFileProductionJobs.mockResolvedValue([{ id: "job-new", files: [] }]);

		await completeStreamTurn({
			...defaultParams,
			fullResponse: "",
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: {
						jobId: "job-new",
						ok: false,
						evidenceReady: false,
						error: "Renderer failed",
					},
				},
			],
		});

		const assistantCall = mockCreateMessage.mock.calls.find(
			(call) => call[1] === "assistant",
		);
		expect(assistantCall?.[2]).toBe("");
		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantResponse: "",
			}),
		);
		expect(mockEnqueueChunk).not.toHaveBeenCalledWith(
			expect.stringContaining("Note:"),
		);
		expect(getLatestEndPayload()).toMatchObject({
			completionWarningCodes: ["file_production_failed"],
		});
		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
	});

	it("does not emit terminal success while durable file assignment is held", async () => {
		const held = createDeferred<void>();
		const entered = createDeferred<void>();
		mockGetFileProductionJobs.mockResolvedValue([{ id: "job-new", files: [] }]);
		mockAssignFileProductionJobs.mockImplementationOnce(async () => {
			entered.resolve();
			await held.promise;
		});
		const completion = completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});
		await entered.promise;
		try {
			expect(mockCloseDownstream).not.toHaveBeenCalled();
		} finally {
			held.resolve();
			await completion;
		}
		expect(getLatestEndPayload()).toMatchObject({
			assistantMessageId: "asst-msg-1",
		});
	});

	it.each(["failed", "stopped", "late stop"])(
		"emits consumable %s file-finalization observation without a generic error frame",
		async (ending) => {
			const ledger = await import("./turn-ledger");
			const markerWriter = vi
				.spyOn(ledger, "recordFileAssociationFailure")
				.mockImplementation((input) => ({
					version: 1,
					status: "failed",
					cause: "file_association_failed",
					wasStopped: input.wasStopped,
				}));
			const errorSpy = vi
				.spyOn(console, "error")
				.mockImplementation(() => undefined);
			const modelCompletion = {
				version: 1 as const,
				turnId: "turn",
				segmentId: "segment",
				phase: "working" as const,
				outcome: "answered" as const,
				stopCause: "natural_stop" as const,
				workingStopCause: "natural_stop" as const,
				closingAttempted: false,
			};
			const snapshot: NormalChatContinuationSnapshot = {
				version: 1,
				fidelity: "exact",
				turnId: "turn",
				segmentId: "segment",
				original: {
					providerId: "p",
					providerBaseUrl: "https://test.invalid",
					modelName: "model",
					messages: [],
				},
				prepared: { maxOutputTokens: 1000 },
				steps: [],
				pendingImageEntries: [],
				executions: [],
				events: [],
				usage: [],
				sequence: 0,
				nextAttempt: 1,
				workingSteps: 1,
				closingSegments: [],
				deadlineAt: Date.now() + 10000,
				totalTimeoutMs: 10000,
				completion: modelCompletion,
			};
			let entered = () => {};
			let rejectAssignment: (reason: unknown) => void = () => {};
			const assignmentEntered = new Promise<void>((resolve) => {
				entered = resolve;
			});
			const held = new Promise<void>((_resolve, reject) => {
				rejectAssignment = reject;
			});
			mockGetFileProductionJobs.mockResolvedValue([
				{ id: "job-new", files: [] },
			]);
			mockAssignFileProductionJobs.mockImplementationOnce(async () => {
				if (ending === "late stop") {
					entered();
					await held;
				} else throw new Error("association unavailable");
			});
			const streamId = `critical-file-${ending}`;
			try {
				const completion = completeStreamTurn({
					...defaultParams,
					streamId,
					wasStopped: ending === "stopped",
					completionTurn: {
						segmentId: "segment",
						getSnapshot: () => snapshot,
						finish: async () => undefined,
					},
					toolCallRecords: [
						{
							name: "produce_file",
							input: {},
							status: "done",
							metadata: { jobId: "job-new" },
						},
					],
				});
				if (ending === "late stop") {
					await assignmentEntered;
					requestActiveChatStreamStop({ streamId, userId: "user-1" });
					rejectAssignment(new Error("association unavailable"));
				}
				await completion;
				const parts = mockEnqueueChunk.mock.calls.flatMap((call: string[]) =>
					decodeUiMessageStreamParts(call[0] ?? ""),
				);
				expect(parts).toEqual([
					expect.objectContaining({
						type: "data-stream-metadata",
						data: expect.objectContaining({
							observation: expect.objectContaining({
								state: "terminal",
								streamId,
								conversationId: "conv-1",
								assistantMessageId: "asst-msg-1",
								modelCompletion,
								normalChatFinalization: expect.objectContaining({
									wasStopped: ending !== "failed",
									cause: "file_association_failed",
								}),
								completion: expect.objectContaining({
									outcome: ending === "failed" ? "failed" : "stopped",
								}),
							}),
						}),
					}),
					{
						type: "finish",
						finishReason: ending === "failed" ? "error" : "stop",
					},
					"[DONE]",
				]);
				expect(markerWriter).toHaveBeenCalledTimes(1);
				expect(getLatestEndPayload()).toMatchObject({
					finalContent: "response text",
					assistantMessageId: "asst-msg-1",
				});
				expect(snapshot.completion).toBe(modelCompletion);
			} finally {
				markerWriter.mockRestore();
				errorSpy.mockRestore();
			}
		},
	);

	it.each([false, true])(
		"reports failure without success or generation recovery when file assignment fails (stop=%s)",
		async (wasStopped) => {
			mockGetFileProductionJobs.mockResolvedValue([
				{ id: "job-new", files: [] },
			]);
			mockAssignFileProductionJobs.mockRejectedValueOnce(
				new Error("linkage unavailable"),
			);
			const errorSpy = vi
				.spyOn(console, "error")
				.mockImplementation(() => undefined);
			try {
				await completeStreamTurn({
					...defaultParams,
					wasStopped,
					toolCallRecords: [
						{
							name: "produce_file",
							input: {},
							status: "done",
							metadata: { jobId: "job-new" },
						},
					],
				});
				const parts = mockEnqueueChunk.mock.calls.flatMap((call: string[]) =>
					decodeUiMessageStreamParts(call[0] ?? ""),
				);
				expectModelSafeTerminalError();
				expect(parts).not.toEqual(
					expect.arrayContaining([
						expect.objectContaining({
							type: "data-stream-metadata",
							data: expect.objectContaining({
								assistantMessageId: "asst-msg-1",
							}),
						}),
					]),
				);
			} finally {
				errorSpy.mockRestore();
			}
		},
	);

	it("attaches new file-production jobs from produce_file to the assistant message", async () => {
		mockGetFileProductionJobs.mockResolvedValue([
			{ id: "job-existing" },
			{ id: "job-new" },
		]);

		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});

		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
	});

	it("does no file lookup for a connection-only turn", async () => {
		mockGetFileProductionJobs.mockImplementation(() => {
			throw new Error("file lookup on a no-file turn");
		});
		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [{ name: "files", input: {}, status: "done" }],
		});
		expect(mockGetFileProductionJobs).not.toHaveBeenCalled();
		expect(getLatestEndPayload()).toMatchObject({
			assistantMessageId: "asst-msg-1",
		});
	});

	it("does no job lookup for a legitimate producer refusal with no job ID", async () => {
		mockGetFileProductionJobs.mockImplementation(() => {
			throw new Error("must not adopt global orphans");
		});
		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { ok: false },
				},
			],
		});
		expect(mockGetFileProductionJobs).not.toHaveBeenCalled();
		expect(mockAssignFileProductionJobs).not.toHaveBeenCalled();
		expect(getLatestEndPayload()).toMatchObject({
			assistantMessageId: "asst-msg-1",
		});
	});

	it("uses the current raw failed receipt when display records lost its job identity", async () => {
		mockGetFileProductionJobs.mockResolvedValue([
			{ id: "owned", files: [] },
			{ id: "post-start-foreign", files: [] },
		]);
		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "failed",
					metadata: { ok: false },
				},
			],
			fileProductionToolCalls: [
				{
					name: "produce_file",
					input: {},
					status: "failed",
					metadata: { ok: false, jobId: "owned" },
				},
			],
		});
		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["owned"],
		);
	});

	it("does not claim durable success for a successful producer receipt missing its job ID", async () => {
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		try {
			await completeStreamTurn({
				...defaultParams,
				toolCallRecords: [
					{
						name: "produce_file",
						input: {},
						status: "done",
						metadata: { ok: true, jobStatus: "succeeded" },
					},
				],
			});
			expect(mockGetFileProductionJobs).not.toHaveBeenCalled();
			expectModelSafeTerminalError();
		} finally {
			errorSpy.mockRestore();
		}
	});

	it.each(["queued", "running", "failed", "cancelled"])(
		"links a stopped turn's %s job without waiting for a renderer",
		async (status) => {
			mockGetFileProductionJobs.mockResolvedValue([
				{ id: "job-new", status, files: [] },
			]);
			await completeStreamTurn({
				...defaultParams,
				wasStopped: true,
				toolCallRecords: [
					{
						name: "produce_file",
						input: {},
						status: "done",
						metadata: { jobId: "job-new" },
					},
				],
			});
			expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
				"user-1",
				"conv-1",
				"asst-msg-1",
				["job-new"],
			);
			expect(getLatestEndPayload()).toMatchObject({
				wasStopped: true,
				assistantMessageId: "asst-msg-1",
			});
		},
	);

	it("withholds success when the scoped job read fails", async () => {
		mockGetFileProductionJobs.mockRejectedValueOnce(
			new Error("ledger unavailable"),
		);
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		try {
			await completeStreamTurn({
				...defaultParams,
				toolCallRecords: [
					{
						name: "produce_file",
						input: {},
						status: "done",
						metadata: { jobId: "job-new" },
					},
				],
			});
			expect(mockAssignFileProductionJobs).not.toHaveBeenCalled();
			expectModelSafeTerminalError();
		} finally {
			errorSpy.mockRestore();
		}
	});

	it("uses eager completion facts for reset generation and file-production reconciliation", async () => {
		mockGetFileProductionJobs.mockResolvedValue([
			{ id: "job-existing" },
			{ id: "job-new" },
		]);

		await completeStreamTurn({
			...defaultParams,
			startedResetGeneration: 7,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});

		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
		expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
			expect.objectContaining({
				startedResetGeneration: 7,
			}),
		);
	});

	it("resolves hot completion fact promises before persistence and file-production reconciliation", async () => {
		const startedResetGeneration = Promise.resolve(11);
		mockGetFileProductionJobs.mockResolvedValue([
			{ id: "job-existing" },
			{ id: "job-new" },
		]);

		await completeStreamTurn({
			...defaultParams,
			startedResetGeneration,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});

		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
		expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
			expect.objectContaining({
				startedResetGeneration: 11,
			}),
		);
	});

	it("degrades rejected reset generation facts and still finalizes the stream", async () => {
		const resetGenerationError = new Error("reset generation unavailable");
		const startedResetGeneration = Promise.reject(resetGenerationError);
		startedResetGeneration.catch(() => undefined);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

		try {
			await completeStreamTurn({
				...defaultParams,
				startedResetGeneration,
			});

			expect(mockCreateMessage).toHaveBeenCalledTimes(2);
			expect(mockCreateMessage).toHaveBeenCalledWith(
				"conv-1",
				"assistant",
				"response text",
				"<thinking>reason</thinking>",
				undefined,
				expect.objectContaining({ evidenceStatus: "pending" }),
			);
			expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
				expect.objectContaining({
					assistantMessageId: "asst-msg-1",
				}),
			);
			expect(
				(
					mockRunPostTurnTasks.mock.calls.at(-1)?.[0] as
						| { startedResetGeneration?: number }
						| undefined
				)?.startedResetGeneration,
			).toBeUndefined();
			expect(getLatestEndPayload()).toMatchObject({
				userMessageId: "user-msg-1",
				assistantMessageId: "asst-msg-1",
			});
			expect(getLatestFinishPayload()).toMatchObject({
				type: "finish",
				finishReason: "stop",
			});
			expect(warn).toHaveBeenCalledWith(
				"[CHAT_STREAM] Failed to resolve stream reset generation fact",
				expect.objectContaining({
					conversationId: "conv-1",
					streamId: "stream-1",
					error: resetGenerationError,
				}),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("attaches a job identified by the current producer receipt", async () => {
		mockGetFileProductionJobs.mockResolvedValue([
			{ id: "job-existing", createdAt: 999 },
			{ id: "job-new", createdAt: 999 },
		]);

		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: {
						jobId: "job-new",
					},
				},
			],
		});

		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
	});

	it("attaches new file-production jobs from file-production tool aliases", async () => {
		mockGetFileProductionJobs.mockResolvedValue([{ id: "job-new" }]);

		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "File Production",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});

		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
	});

	it("handles produced generated files from produce_file tool calls", async () => {
		mockGetFileProductionJobs.mockResolvedValue([
			{ id: "job-new", files: [{ id: "gf-new" }] },
		]);
		mockGetChatFilesForMsg.mockResolvedValue([
			{
				id: "gf-new",
				conversationId: "conv-1",
				assistantMessageId: "asst-msg-1",
				artifactId: "artifact-generated",
				documentFamilyId: null,
				documentFamilyStatus: null,
				documentLabel: null,
				documentRole: null,
				versionNumber: null,
				originConversationId: null,
				originAssistantMessageId: null,
				sourceChatFileId: null,
				filename: "output.txt",
				mimeType: "text/plain",
				sizeBytes: 123,
				createdAt: 1_777_140_100,
			},
		]);

		await completeStreamTurn({
			...defaultParams,
			toolCallRecords: [
				{
					name: "produce_file",
					input: {},
					status: "done",
					metadata: { jobId: "job-new" },
				},
			],
		});

		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"asst-msg-1",
			["job-new"],
		);
		expect(mockSyncGeneratedFiles).toHaveBeenCalledWith(
			expect.objectContaining({
				fileIds: ["gf-new"],
			}),
		);
	});

	// Issue 7.5 — the wiring reviewed as untested: does a connection-write-only
	// turn (no file-production call) widen the generatedOutputReconciliation
	// gate and stamp new pending writes onto the FINALIZED assistant message
	// id, does a no-op turn skip it cleanly, and does a rejected snapshot
	// degrade safely instead of crashing or mis-stamping.
	describe("pending-write reconciliation at stream completion", () => {
		it("stamps a new pending write onto the finalized assistant message id for a connection-write-only turn (no file production)", async () => {
			mockListPendingWrites.mockResolvedValue([
				{ id: "pw-existing" },
				{ id: "pw-new" },
			]);

			await completeStreamTurn({
				...defaultParams,
				pendingWriteIdsAtStart: new Set(["pw-existing"]),
				toolCallRecords: [{ name: "files", input: {}, status: "done" }],
			});

			expect(mockListPendingWrites).toHaveBeenCalledWith("user-1", "conv-1");
			expect(mockAssignPendingWrites).toHaveBeenCalledWith(
				"user-1",
				"conv-1",
				"asst-msg-1",
				["pw-new"],
			);
			// A connection-write-only turn must not spuriously stamp file-production
			// jobs — the gate widens for pending writes without pulling in
			// unrelated file-production behavior.
			expect(mockAssignFileProductionJobs).not.toHaveBeenCalled();
		});

		it("widens the reconciliation gate for any of the four connection tool names, not just files", async () => {
			mockListPendingWrites.mockResolvedValue([{ id: "pw-new" }]);

			await completeStreamTurn({
				...defaultParams,
				pendingWriteIdsAtStart: new Set(),
				toolCallRecords: [{ name: "calendar", input: {}, status: "done" }],
			});

			expect(mockAssignPendingWrites).toHaveBeenCalledWith(
				"user-1",
				"conv-1",
				"asst-msg-1",
				["pw-new"],
			);
		});

		it("does not stamp anything when a connection-write-only turn creates no new pending write", async () => {
			mockListPendingWrites.mockResolvedValue([{ id: "pw-existing" }]);

			await completeStreamTurn({
				...defaultParams,
				pendingWriteIdsAtStart: new Set(["pw-existing"]),
				toolCallRecords: [{ name: "email", input: {}, status: "done" }],
			});

			expect(mockListPendingWrites).toHaveBeenCalledWith("user-1", "conv-1");
			expect(mockAssignPendingWrites).not.toHaveBeenCalled();
		});

		it("never queries pending writes when the turn had no file-production or connection tool call", async () => {
			await completeStreamTurn({
				...defaultParams,
				pendingWriteIdsAtStart: new Set(["pw-existing"]),
				toolCallRecords: [{ name: "research_web", input: {}, status: "done" }],
			});

			expect(mockListPendingWrites).not.toHaveBeenCalled();
			expect(mockAssignPendingWrites).not.toHaveBeenCalled();
		});

		it("degrades pending-write reconciliation safely when the pendingWriteIdsAtStart fact rejects, without crashing the turn", async () => {
			const snapshotError = new Error("pending-write snapshot failed");
			const rejectedSnapshot = Promise.reject(snapshotError);
			rejectedSnapshot.catch(() => undefined);
			const warn = vi
				.spyOn(console, "warn")
				.mockImplementation(() => undefined);

			try {
				await completeStreamTurn({
					...defaultParams,
					pendingWriteIdsAtStart: rejectedSnapshot,
					toolCallRecords: [{ name: "files", input: {}, status: "done" }],
				});

				expect(mockListPendingWrites).not.toHaveBeenCalled();
				expect(mockAssignPendingWrites).not.toHaveBeenCalled();
				expect(getLatestEndPayload()).toMatchObject({
					assistantMessageId: "asst-msg-1",
				});
				expect(getLatestFinishPayload()).toMatchObject({
					type: "finish",
					finishReason: "stop",
				});
				expect(warn).toHaveBeenCalledWith(
					"[CHAT_STREAM] Failed to snapshot pending writes at stream start",
					expect.objectContaining({
						conversationId: "conv-1",
						streamId: "stream-1",
						error: snapshotError,
					}),
				);
			} finally {
				warn.mockRestore();
			}
		});

		it("resolves a hot (promise) pendingWriteIdsAtStart fact before stamping the finalized assistant message", async () => {
			mockListPendingWrites.mockResolvedValue([
				{ id: "pw-existing" },
				{ id: "pw-new" },
			]);

			await completeStreamTurn({
				...defaultParams,
				pendingWriteIdsAtStart: Promise.resolve(new Set(["pw-existing"])),
				toolCallRecords: [{ name: "photos", input: {}, status: "done" }],
			});

			expect(mockAssignPendingWrites).toHaveBeenCalledWith(
				"user-1",
				"conv-1",
				"asst-msg-1",
				["pw-new"],
			);
		});
	});

	// What the USER chose for the turn (see $lib/message-user-intent.ts): the
	// orchestrator hands the record over, and it is written to the assistant
	// message AND repeated on the terminal frame, so the provenance line reads
	// the same live as after a reload.
	describe("the user's per-turn choices (userIntent)", () => {
		function getPersistedAssistantMetadata(): Record<string, unknown> {
			const assistantCall = mockCreateMessage.mock.calls[1];
			return (assistantCall?.[5] ?? {}) as Record<string, unknown>;
		}

		it("persists the record and carries it on the terminal frame", async () => {
			const userIntent = {
				skill: { id: "skill-1", displayName: "Invoice reply" },
				webSearch: true,
			} as const;

			await completeStreamTurn({ ...defaultParams, userIntent });

			expect(getPersistedAssistantMetadata()).toMatchObject({ userIntent });
			expect(getLatestEndPayload()).toMatchObject({ userIntent });
		});

		// The model loading a skill or searching the web by itself is not the
		// user's choice: with no record handed over, none is written, whatever
		// the turn's tool calls were.
		it("writes no record when the user chose nothing, whatever the model did", async () => {
			await completeStreamTurn({
				...defaultParams,
				toolCallRecords: [
					{ name: "use_skill", input: { id: "skill-1" }, status: "done" },
					{ name: "research_web", input: {}, status: "done" },
				],
			});

			expect(getPersistedAssistantMetadata()).not.toHaveProperty("userIntent");
			expect(getLatestEndPayload()).not.toHaveProperty("userIntent");
		});
	});

	describe("follow-up suggestions (owner idea, variant A)", () => {
		function getPersistedAssistantMetadata(): Record<string, unknown> {
			// createTurnMessage (finalize.ts) calls createMessage(conversationId,
			// role, content, thinking, serverSegments, metadata) for the
			// assistant message — the second createMessage call this turn makes
			// (the first persists the user message).
			const assistantCall = mockCreateMessage.mock.calls[1];
			return (assistantCall?.[5] ?? {}) as Record<string, unknown>;
		}

		it("asks the control model and emits + persists the result on a normal completed turn", async () => {
			mockGenerateFollowUpSuggestions.mockResolvedValue([
				"What about the sequel?",
				"Any other examples?",
			]);

			await completeStreamTurn(defaultParams);

			expect(mockGenerateFollowUpSuggestions).toHaveBeenCalledWith({
				userId: "user-1",
				conversationId: "conv-1",
				userMessage: "user message",
				assistantResponse: "response text",
				recentHistory: [],
				responseLanguage: "en",
				goneMarkLetters: [],
			});
			expect(getLatestEndPayload()).toMatchObject({
				followUps: ["What about the sequel?", "Any other examples?"],
			});
			expect(getPersistedAssistantMetadata()).toMatchObject({
				followUps: ["What about the sequel?", "Any other examples?"],
			});
		});

		it("names the language once and hands it to the suggester, the post-turn tail and the stored message", async () => {
			// The model named Hungarian for the person while the reply's own words
			// read English: the chips, the rail and the record follow the person.
			mockResolveTurnReplyLanguage.mockResolvedValue({
				language: "hu",
				reply: "en",
				via: "model",
			});

			await completeStreamTurn({ ...defaultParams, uiLanguage: "en" });

			// Asked once, with the reply as the person got it, the message it
			// answers and the account's UI language as the last fallback.
			expect(mockResolveTurnReplyLanguage).toHaveBeenCalledTimes(1);
			expect(mockResolveTurnReplyLanguage).toHaveBeenCalledWith({
				userId: "user-1",
				conversationId: "conv-1",
				reply: "response text",
				latestUserMessage: "user message",
				uiLanguage: "en",
			});
			expect(mockGenerateFollowUpSuggestions).toHaveBeenCalledWith(
				expect.objectContaining({ responseLanguage: "hu" }),
			);
			expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
				expect.objectContaining({ responseLanguage: "hu" }),
			);
			// Both are kept on the message: the language the conversation was in for
			// the person (the next turn's fallback) and what the reply's words said
			// (the record behind the log line).
			expect(getPersistedAssistantMetadata()).toMatchObject({
				conversationLanguage: "hu",
				replyLanguage: "en",
			});
		});

		it("falls to the account's UI language, and stores nothing, when the reading fails", async () => {
			mockResolveTurnReplyLanguage.mockRejectedValue(new Error("db down"));

			await completeStreamTurn({ ...defaultParams, uiLanguage: "hu" });

			expect(mockGenerateFollowUpSuggestions).toHaveBeenCalledWith(
				expect.objectContaining({ responseLanguage: "hu" }),
			);
			expect(getPersistedAssistantMetadata()).not.toHaveProperty(
				"replyLanguage",
			);
			expect(getPersistedAssistantMetadata()).not.toHaveProperty(
				"conversationLanguage",
			);
		});

		it("hands the suggester the bounded prior-turn window, user/assistant rows only", async () => {
			mockListMessageWindow.mockResolvedValue({
				messages: [
					{ role: "user", content: "earlier question" },
					{ role: "assistant", content: "earlier answer" },
					{ role: "system", content: "system noise" },
				],
				hasMoreBefore: true,
			});

			await completeStreamTurn(defaultParams);

			expect(mockListMessageWindow).toHaveBeenCalledWith("conv-1", {
				limit: 6,
			});
			expect(mockGenerateFollowUpSuggestions).toHaveBeenCalledWith(
				expect.objectContaining({
					recentHistory: [
						{ role: "user", content: "earlier question" },
						{ role: "assistant", content: "earlier answer" },
					],
				}),
			);
		});

		// Task 17 fix round 1: only a chat that had marks is checked for them.
		it("hands the suggester the letters of the marks the window and this turn carried", async () => {
			mockListMessageWindow.mockResolvedValue({
				// The window's rows carry their pictures record (ChatMessage.pictures).
				messages: [
					{
						role: "user",
						content: "Move the sofa from box A to box B.",
						pictures: {
							refs: [],
							open: null,
							marks: { letters: ["A", "B"] },
						},
					},
					{ role: "assistant", content: "Moved." },
				] as never,
				hasMoreBefore: false,
			});
			await completeStreamTurn({
				...defaultParams,
				preparedContext: {
					...defaultParams.preparedContext,
					userPictures: {
						refs: [],
						open: null,
						marks: { letters: ["C"] },
					} as never,
				},
			});
			expect(mockGenerateFollowUpSuggestions).toHaveBeenCalledWith(
				expect.objectContaining({ goneMarkLetters: ["A", "B", "C"] }),
			);
		});

		it("still asks for suggestions (with no history) when the prior-turn read fails", async () => {
			mockListMessageWindow.mockRejectedValue(new Error("db down"));

			await completeStreamTurn(defaultParams);

			expect(mockGenerateFollowUpSuggestions).toHaveBeenCalledWith(
				expect.objectContaining({ recentHistory: [] }),
			);
		});

		it("does not read the prior-turn window when the suggester is skipped", async () => {
			await completeStreamTurn({ ...defaultParams, wasStopped: true });

			expect(mockListMessageWindow).not.toHaveBeenCalled();
		});

		it("skips the control-model call and omits followUps when the turn was stopped early", async () => {
			await completeStreamTurn({ ...defaultParams, wasStopped: true });

			expect(mockGenerateFollowUpSuggestions).not.toHaveBeenCalled();
			expect(getLatestEndPayload()).not.toHaveProperty("followUps");
			expect(getPersistedAssistantMetadata()).not.toHaveProperty("followUps");
		});

		it("skips the control-model call while a tool call is still running", async () => {
			await completeStreamTurn({
				...defaultParams,
				toolCallRecords: [{ name: "web_search", input: {}, status: "running" }],
			});

			expect(mockGenerateFollowUpSuggestions).not.toHaveBeenCalled();
			expect(getLatestEndPayload()).not.toHaveProperty("followUps");
		});

		it("skips the control-model call when there is no finished answer to base suggestions on", async () => {
			await completeStreamTurn({ ...defaultParams, fullResponse: "   " });

			expect(mockGenerateFollowUpSuggestions).not.toHaveBeenCalled();
		});

		it("omits followUps from the terminal frame and persisted metadata when the control model fails silently", async () => {
			mockGenerateFollowUpSuggestions.mockResolvedValue(null);

			await completeStreamTurn(defaultParams);

			expect(getLatestEndPayload()).not.toHaveProperty("followUps");
			expect(getPersistedAssistantMetadata()).not.toHaveProperty("followUps");
		});

		it("never fails the turn when the follow-up seam itself throws", async () => {
			mockGenerateFollowUpSuggestions.mockRejectedValue(new Error("boom"));
			const errorSpy = vi
				.spyOn(console, "error")
				.mockImplementation(() => undefined);

			try {
				await completeStreamTurn(defaultParams);

				expect(getLatestEndPayload()).toMatchObject({
					assistantMessageId: "asst-msg-1",
				});
				expect(getLatestEndPayload()).not.toHaveProperty("followUps");
				expect(getLatestFinishPayload()).toMatchObject({
					type: "finish",
					finishReason: "stop",
				});
			} finally {
				errorSpy.mockRestore();
			}
		});
	});

	// A reply that asks the person stops where it asks and is saved as a segment;
	// the answer carries the same reply on. Nothing about it is regenerated.
	describe("a reply that paused to ask", () => {
		const STOPPED_BEFORE_ANSWER =
			"The user stopped the reply before answering.";
		const ENDED_BEFORE_ANSWER = "The reply ended before the user answered.";
		const capture: AskResumeCapture = {
			v: 1,
			messages: [
				{ role: "assistant", content: [{ type: "text", text: "Which one?" }] },
			],
			results: [],
		};
		const askPause = { questionId: "q-1", capture };
		const askCall = {
			callId: "call-ask",
			name: "ask_user",
			input: { questions: [] },
			status: "done" as const,
			outputSummary: "Asked the user; the reply paused for the answer.",
			resultDigest: null,
			metadata: { paused: true, questionId: "q-1" },
		};
		const askSegment = { type: "tool_call" as const, ...askCall };

		function getSavedAssistantSegments(): unknown {
			// createMessage(conversationId, role, content, thinking, serverSegments,
			// metadata): the assistant row is the second message this turn saves.
			return mockCreateMessage.mock.calls[1]?.[4];
		}

		it("gives a paused segment no follow-up chips and names its question in the terminal metadata", async () => {
			mockGenerateFollowUpSuggestions.mockResolvedValue([
				"What about the sequel?",
			]);

			await completeStreamTurn({ ...defaultParams, askPause });

			expect(mockGenerateFollowUpSuggestions).not.toHaveBeenCalled();
			// finalize got the pause: the question is tied to the row that asked it
			expect(mockStampAskQuestion).toHaveBeenCalledWith({
				userId: "user-1",
				questionId: "q-1",
				assistantMessageId: "asst-msg-1",
				capture,
			});
			const payload = getLatestEndPayload();
			expect(payload).toMatchObject({
				waitingQuestionId: "q-1",
				assistantMessageId: "asst-msg-1",
				wasStopped: false,
			});
			expect(payload).not.toHaveProperty("followUps");
			expect(mockCreateMessage.mock.calls[1]?.[5]).not.toHaveProperty(
				"followUps",
			);
		});

		it("sends the paused ending before it clears the stream buffer", async () => {
			// The buffer holds the listeners of a browser that reloaded while the
			// reply streamed: it learns the question from this frame or never.
			const order: string[] = [];
			mockEnqueueChunk.mockImplementation((chunk: string) => {
				for (const part of decodeUiMessageStreamParts(chunk)) {
					if (part === "[DONE]") order.push("done");
					else if (part.type === "data-stream-metadata") order.push("metadata");
				}
				return true;
			});
			mockClearStreamBuffer.mockImplementation(() => {
				order.push("clear");
			});
			mockCloseDownstream.mockImplementation(() => {
				order.push("close");
			});

			await completeStreamTurn({ ...defaultParams, askPause });

			expect(order).toEqual(["metadata", "done", "clear", "close"]);
			expect(getLatestEndPayload()).toMatchObject({ waitingQuestionId: "q-1" });
		});

		it.each([
			["changed no row", async () => false],
			[
				"threw",
				async () => {
					throw new Error("FOREIGN KEY constraint failed");
				},
			],
		])(
			"leaves waitingQuestionId out when the stamp %s",
			async (_label, stamp) => {
				mockStampAskQuestion.mockImplementation(stamp);
				const errorSpy = vi
					.spyOn(console, "error")
					.mockImplementation(() => undefined);

				try {
					await completeStreamTurn({ ...defaultParams, askPause });

					const payload = getLatestEndPayload();
					expect(payload).toMatchObject({ assistantMessageId: "asst-msg-1" });
					expect(payload).not.toHaveProperty("waitingQuestionId");
					expect(getLatestFinishPayload()).toMatchObject({
						finishReason: "stop",
					});
				} finally {
					errorSpy.mockRestore();
				}
			},
		);

		it("saves a paused segment that has no words of its own, with its ask call as it was recorded", async () => {
			await completeStreamTurn({
				...defaultParams,
				fullResponse: "",
				thinkingContent: "",
				serverSegments: [askSegment],
				toolCallRecords: [askCall],
				askPause,
			});

			expect(mockCreateMessage).toHaveBeenCalledWith(
				"conv-1",
				"assistant",
				"",
				undefined,
				[askSegment],
				expect.objectContaining({ evidenceStatus: "pending" }),
			);
			expect(getLatestEndPayload()).toMatchObject({ waitingQuestionId: "q-1" });
		});

		it("saves a stopped turn's ask call as stopped before an answer, and pauses nothing", async () => {
			await completeStreamTurn({
				...defaultParams,
				wasStopped: true,
				serverSegments: [{ type: "text", content: "Which one?" }, askSegment],
				toolCallRecords: [askCall],
			});

			// A later turn's history must not read a question still open. The summary
			// says it and the digest stays as it was (the paused call has none), so
			// history reads the sentence once, not as both summary and detail.
			expect(getSavedAssistantSegments()).toEqual([
				{ type: "text", content: "Which one?" },
				{ ...askSegment, outputSummary: STOPPED_BEFORE_ANSWER },
			]);
			expect(mockStampAskQuestion).not.toHaveBeenCalled();
			const payload = getLatestEndPayload();
			expect(payload).toMatchObject({ wasStopped: true });
			expect(payload).not.toHaveProperty("waitingQuestionId");
		});

		it("saves the ask call of a turn that ended without pausing as ended before the user answered", async () => {
			// an error ending that kept the words, the whole-generation fallback, or a
			// pause the turn declined: the question is discarded, so nothing is open
			await completeStreamTurn({
				...defaultParams,
				serverSegments: [{ type: "text", content: "Which one?" }, askSegment],
				toolCallRecords: [askCall],
			});

			expect(getSavedAssistantSegments()).toEqual([
				{ type: "text", content: "Which one?" },
				{ ...askSegment, outputSummary: ENDED_BEFORE_ANSWER },
			]);
			expect(mockStampAskQuestion).not.toHaveBeenCalled();
			expect(getLatestEndPayload()).not.toHaveProperty("waitingQuestionId");
		});

		it.each([
			["a stopped turn", true],
			["a turn that ended without pausing", false],
		])(
			"leaves the other calls of %s, and an ask that did not pause, as they were",
			async (_label, wasStopped) => {
				const searchSegment = {
					type: "tool_call" as const,
					callId: "call-search",
					name: "research_web",
					input: { query: "wall colours" },
					status: "done" as const,
					outputSummary: "Found 2 sources.",
					resultDigest: "Source B prefers grey.",
				};
				// the model sent a card the tool refused: nobody was asked
				const refusedAsk = {
					...askSegment,
					callId: "call-ask-refused",
					outputSummary: "Question 1 takes one pick.",
					metadata: { ok: false, evidenceReady: false },
				};

				await completeStreamTurn({
					...defaultParams,
					wasStopped,
					serverSegments: [searchSegment, refusedAsk],
					toolCallRecords: [],
				});

				expect(getSavedAssistantSegments()).toEqual([
					searchSegment,
					refusedAsk,
				]);
			},
		);

		it("pauses nothing for a stopped turn, even when handed a pause", async () => {
			await completeStreamTurn({
				...defaultParams,
				wasStopped: true,
				askPause,
			});

			expect(mockStampAskQuestion).not.toHaveBeenCalled();
			expect(getLatestEndPayload()).not.toHaveProperty("waitingQuestionId");
		});

		it("keeps a paused segment's ask call as recorded: it waits for its answer", async () => {
			await completeStreamTurn({
				...defaultParams,
				serverSegments: [askSegment],
				toolCallRecords: [askCall],
				askPause,
			});

			expect(getSavedAssistantSegments()).toEqual([askSegment]);
		});
	});

	// A segment that carries a reply on from the person's answer is an ordinary
	// turn that names the row it continues, can cite what the reply found before it
	// asked, and settles the question it answers.
	describe("a segment that carries a reply on from an answer", () => {
		const earlierSearch: ToolCallEntry = {
			callId: "call-search",
			name: "research_web",
			input: { query: "wall colours" },
			status: "done",
			candidates: [
				{
					id: "src-b",
					title: "Page B",
					url: "https://example.com/b",
					sourceType: "web",
				},
			],
		};
		const ownSearch: ToolCallEntry = {
			callId: "call-search-2",
			name: "research_web",
			input: { query: "finishes" },
			status: "done",
			candidates: [
				{
					id: "src-c",
					title: "Page C",
					url: "https://example.com/c",
					sourceType: "web",
				},
			],
		};
		const askResume = {
			questionId: "q-1",
			claim: "claim-1",
			askedMessageId: "asst-0",
			askToolCallId: "call-ask",
			priorSegmentToolCalls: [earlierSearch],
			userTexts: ["see https://example.com/palette"],
			answerDigest: {
				outputSummary: "The user picked: Grey",
				resultDigest: "answers:\n- Which colour?: Grey",
			},
		};
		// Page B was found before the question, Page C by this segment, and the
		// palette is an address the person typed into their answer
		const response =
			"Grey suits it ([Page B](https://example.com/b)), with a light finish ([Page C](https://example.com/c)); the [palette](https://example.com/palette) shows both. [Made up](https://example.com/invented)";
		const resumed = {
			...defaultParams,
			skipPersistUserMessage: true,
			fullResponse: response,
			toolCallRecords: [ownSearch],
			turnOrigin: "ask_resume" as const,
		};

		function savedSegment() {
			const call = mockCreateMessage.mock.calls[0];
			return { content: String(call?.[2]), metadata: call?.[5] };
		}

		beforeEach(() => {
			mockCreateMessage.mockReset();
			mockCreateMessage.mockResolvedValue(defaultAssistantMsg);
		});

		it("names the row a resume segment continues and lets it cite what the reply found earlier", async () => {
			await completeStreamTurn({ ...resumed, askResume });

			const { content, metadata } = savedSegment();
			// the person's message is not saved again; the segment names the row it continues
			expect(mockCreateMessage).toHaveBeenCalledTimes(1);
			expect(metadata).toMatchObject({ continuesMessageId: "asst-0" });
			// a link to a source an earlier segment found survives the citation repair,
			// so does this segment's own, and so does an address the person typed
			expect(content).toContain("(https://example.com/b)");
			expect(content).toContain("(https://example.com/c)");
			expect(content).toContain("(https://example.com/palette)");
			// ... and one nothing found or the person typed does not
			expect(content).not.toContain("https://example.com/invented");
		});

		it("would strip what an earlier segment found, and what the person typed, were they not carried across", async () => {
			await completeStreamTurn({
				...resumed,
				askResume: { ...askResume, priorSegmentToolCalls: [], userTexts: [] },
			});

			const { content } = savedSegment();
			expect(content).toContain("(https://example.com/c)");
			expect(content).not.toContain("https://example.com/b");
			expect(content).not.toContain("https://example.com/palette");
		});

		it("names no row for a turn that is not a resume", async () => {
			mockCreateMessage.mockReset();
			mockCreateMessage
				.mockResolvedValueOnce(defaultUserMsg)
				.mockResolvedValueOnce(defaultAssistantMsg);

			await completeStreamTurn({ ...defaultParams, toolCallRecords: [] });

			expect(mockCreateMessage.mock.calls[1]?.[5]).not.toHaveProperty(
				"continuesMessageId",
			);
			expect(mockSettleAskQuestion).not.toHaveBeenCalled();
		});

		it("hands finalize the question to settle, with the claim and the answer for the ask call", async () => {
			await completeStreamTurn({ ...resumed, askResume });

			expect(mockSettleAskQuestion).toHaveBeenCalledWith({
				userId: "user-1",
				questionId: "q-1",
				claim: "claim-1",
			});
			expect(mockUpdateAssistantToolCallResult).toHaveBeenCalledWith({
				conversationId: "conv-1",
				messageId: "asst-0",
				callId: "call-ask",
				toolName: "ask_user",
				questionId: "q-1",
				outputSummary: "The user picked: Grey",
				resultDigest: "answers:\n- Which colour?: Grey",
			});
		});

		it("settles the question of a segment that was stopped: the segment is saved all the same", async () => {
			await completeStreamTurn({ ...resumed, wasStopped: true, askResume });

			expect(savedSegment().metadata).toMatchObject({
				wasStopped: true,
				continuesMessageId: "asst-0",
			});
			expect(mockSettleAskQuestion).toHaveBeenCalledTimes(1);
		});

		it("settles the answered question and stamps the new one when the segment asks again", async () => {
			const capture: AskResumeCapture = { v: 1, messages: [], results: [] };

			await completeStreamTurn({
				...resumed,
				askResume,
				askPause: { questionId: "q-2", capture },
			});

			expect(mockSettleAskQuestion).toHaveBeenCalledWith(
				expect.objectContaining({ questionId: "q-1" }),
			);
			expect(mockStampAskQuestion).toHaveBeenCalledWith(
				expect.objectContaining({ questionId: "q-2" }),
			);
			expect(mockSettleAskQuestion.mock.invocationCallOrder[0]).toBeLessThan(
				mockStampAskQuestion.mock.invocationCallOrder[0],
			);
			expect(getLatestEndPayload()).toMatchObject({ waitingQuestionId: "q-2" });
		});
	});
	// Reviewer B reproducer. Contract (AGENTS.md chat-turn, stream-completion.ts:602-610,
	// existing test "still reports a failure when the conversation is there"): a stopped
	// turn whose conversation is still there but whose save fails ends with the error.
	// The only difference here is that the turn called produce_file.
	describe("reviewer B: stopped turn with a file-production call whose save fails", () => {
		let streamController: AbortController;
		beforeEach(() => {
			streamController = new AbortController();
			vi.spyOn(console, "error").mockImplementation(() => {});
			vi.spyOn(console, "info").mockImplementation(() => {});
			registerActiveChatStream({
				streamId: "stream-1",
				userId: "user-1",
				conversationId: "conv-1",
				controller: streamController,
			});
			requestActiveChatStreamStop({ streamId: "stream-1", userId: "user-1" });
		});
		afterEach(() => {
			unregisterActiveChatStream("stream-1", streamController);
		});

		it.each([
			{
				label: "no file-production call (control)",
				records: [] as ToolCallEntry[],
			},
			{
				label: "a produce_file call",
				records: [
					{
						name: "produce_file",
						input: {},
						status: "done",
						metadata: { jobId: "job-new" },
					},
				] as ToolCallEntry[],
			},
		])(
			"assistant persistence offline, $label: ends with an explicit error",
			async ({ records }) => {
				mockCreateMessage
					.mockReset()
					.mockResolvedValueOnce({ id: "user-msg-1" })
					.mockRejectedValueOnce(new Error("assistant persistence offline"));
				mockGetFileProductionJobs.mockResolvedValue([
					{ id: "job-new", files: [] },
				]);

				await completeStreamTurn({
					...defaultParams,
					wasStopped: true,
					toolCallRecords: records,
				});

				// Conversation still there; nothing was saved.
				const parts = getStreamParts();
				console.log(
					"REVIEW-B parts:",
					JSON.stringify(
						parts.map((p) =>
							p === "[DONE]"
								? p
								: { type: p.type, data: (p as { data?: unknown }).data },
						),
					),
				);
				expectModelSafeTerminalError();
			},
		);
	});
});
