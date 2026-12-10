import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { recordMessageAnalytics } from "$lib/server/services/analytics";
import type { ChatFile } from "$lib/server/services/chat-files";
import type { ConversationDraft } from "$lib/server/services/conversations";
import { getArtifactsForUser } from "$lib/server/services/knowledge";
import { recordMemoryBehaviorEvent } from "$lib/server/services/memory-behavior-log";
import { buildAssistantEvidenceSummary } from "$lib/server/services/message-evidence";
import type { ChatMessage } from "$lib/server/services/messages-types";
import { getProjectReferenceContext } from "$lib/server/services/task-state";
import { resolveWorkingDocumentSelection } from "$lib/server/services/working-document-selection";
import type { AskResumeCapture } from "./ask-questions";
import type { FinalizeChatTurnDurableReceipt } from "./finalize";

const { mockRecordReplyImages } = vi.hoisted(() => ({
	mockRecordReplyImages: vi.fn(async () => undefined),
}));
vi.mock("../image-search-analytics/display", () => ({
	recordReplyImages: mockRecordReplyImages,
}));

const {
	mockJudgeFinishedTurn,
	mockListMessages,
	mockRefreshConversationSummary,
	mockResolveWorkingDocumentSelection,
	mockRunUserMemoryMaintenance,
	mockSyncGeneratedFilesToMemory,
	mockShouldTrackTaskContinuityFromTurn,
	mockIsConversationIncognito,
	mockCreateMessage,
	mockPersistUserTurnAttachments,
	mockPersistAssistantTurnState,
	mockPersistAssistantEvidence,
	mockRunPostTurnTasks,
	mockRecordAssistantTurnAnalytics,
	mockGenerateShortLocalText,
	mockUpdateMessageRailSummary,
	mockRecordToolCallActivityEvents,
	mockRecordSkillUseActivityEvent,
	mockRecordTurnOriginActivityEvent,
	mockNameConversationAfterTurn,
	mockStampAskQuestion,
	mockSettleAskQuestion,
	mockUpdateAssistantToolCallResult,
} = vi.hoisted(() => ({
	mockJudgeFinishedTurn: vi.fn(
		async (): Promise<{
			status: "skipped" | "explicit" | "marathon" | "idle";
		}> => ({ status: "idle" }),
	),
	mockListMessages: vi.fn(async () => [] as ChatMessage[]),
	mockRefreshConversationSummary: vi.fn(async () => undefined),
	mockSyncGeneratedFilesToMemory: vi.fn(async () => undefined),
	mockResolveWorkingDocumentSelection: vi.fn(() => ({
		documentFocused: false,
		currentDocument: null,
		latestGeneratedDocumentIds: [],
		activeFocus: { artifactIds: [] },
		correction: { hasSignal: false, targetArtifactIds: [] },
		recentRefinement: { familyId: null, artifactIds: [] },
		reset: { hasSignal: false, suppressCarryover: false },
		currentTurnReasonCodesByArtifactId: new Map(),
		prompt: { reasonCodesByArtifactId: new Map() },
		workingSet: {
			candidateArtifactIds: [],
			candidateSignalsByArtifactId: new Map(),
		},
		retrieval: {
			preferredArtifactId: null,
			preferredGeneratedFamilyId: null,
			suppressGeneratedCarryover: false,
			hasExplicitResetSignal: false,
		},
		taskEvidence: {
			protectedArtifactIds: [],
			workingDocumentProtectedArtifactIds: [],
		},
	})),
	mockRunUserMemoryMaintenance: vi.fn(async () => undefined),
	mockShouldTrackTaskContinuityFromTurn: vi.fn(() => true),
	mockIsConversationIncognito: vi.fn(async () => false),
	mockCreateMessage: vi.fn(),
	mockPersistUserTurnAttachments: vi.fn(),
	mockPersistAssistantTurnState: vi.fn(),
	mockPersistAssistantEvidence: vi.fn(),
	mockRunPostTurnTasks: vi.fn(),
	mockRecordAssistantTurnAnalytics: vi.fn(async () => undefined),
	// A1/Fix 2 — the rail-summary step's control-model seam and its write-back.
	// Mocking ./short-local-text keeps the real rail-summary.ts + finalize-steps
	// gate in play (importActual) while the ≥200-char wiring tests below never
	// reach the real control model — the fragility the reviewer flagged.
	mockGenerateShortLocalText: vi.fn(async () => null as string | null),
	mockUpdateMessageRailSummary: vi.fn(async () => undefined),
	mockRecordToolCallActivityEvents: vi.fn(async () => undefined),
	mockRecordSkillUseActivityEvent: vi.fn(async () => undefined),
	mockRecordTurnOriginActivityEvent: vi.fn(async () => undefined),
	mockNameConversationAfterTurn: vi.fn(),
	mockStampAskQuestion: vi.fn(),
	mockSettleAskQuestion: vi.fn(),
	mockUpdateAssistantToolCallResult: vi.fn(),
}));

// A reply that paused to ask is tied to its question here, and the question a
// reply carries on from is settled, at their own seam: the store is tested on a
// real database in ask-questions.test.ts.
vi.mock("./ask-questions", () => ({
	stampAskQuestion: mockStampAskQuestion,
	settleAskQuestion: mockSettleAskQuestion,
}));

// finalizeChatTurn fans post-turn work out to ./finalize-steps in one ordered
// sequence. The finalizeChatTurn tests seam at that module boundary; the direct
// tests of the steps below reach for the real implementations through
// vi.importActual("./finalize-steps").
vi.mock("$lib/server/services/chat-turn/finalize-steps", () => ({
	persistUserTurnAttachments: mockPersistUserTurnAttachments,
	persistAssistantTurnState: mockPersistAssistantTurnState,
	persistAssistantEvidence: mockPersistAssistantEvidence,
	runPostTurnTasks: mockRunPostTurnTasks,
	recordAssistantTurnAnalytics: mockRecordAssistantTurnAnalytics,
	nameConversationAfterTurn: mockNameConversationAfterTurn,
}));

vi.mock("$lib/server/services/chat-files", () => ({
	syncGeneratedFilesToMemory: mockSyncGeneratedFilesToMemory,
	getChatFilesForAssistantMessage: vi.fn(async () => []),
}));

vi.mock("$lib/server/services/analytics", () => ({
	recordMessageAnalytics: vi.fn(async () => undefined),
}));

vi.mock("$lib/server/services/activity-events", () => ({
	recordToolCallActivityEvents: mockRecordToolCallActivityEvents,
	recordSkillUseActivityEvent: mockRecordSkillUseActivityEvent,
	recordTurnOriginActivityEvent: mockRecordTurnOriginActivityEvent,
}));

vi.mock("$lib/server/services/memory-controls", () => ({
	isConversationIncognito: mockIsConversationIncognito,
	isMemoryActiveForConversation: vi.fn(async () => true),
	isUserMemoryEnabled: vi.fn(async () => true),
}));

vi.mock("$lib/server/services/messages", () => ({
	createMessage: mockCreateMessage,
	listMessages: mockListMessages,
	updateMessageEvidence: vi.fn(async () => undefined),
	updateMessageWebCitationAudit: vi.fn(async () => undefined),
	// The answer a resume's segment writes into the call of the row that asked.
	updateAssistantToolCallResult: mockUpdateAssistantToolCallResult,
	// A1 — runPostTurnTasks (importActual) now transitively reaches the
	// rail-summary step, which writes back through this seam. The short-reply
	// tests skip it (below the 200-char threshold); the ≥200-char wiring test
	// below asserts it actually lands.
	updateMessageRailSummary: mockUpdateMessageRailSummary,
}));

// Fix 2 — the rail-summary control-model seam. Mocked so the real
// rail-summary.ts (reached through importActual("./finalize-steps")) never
// hits the self-hosted control model in tests.
vi.mock("./short-local-text", () => ({
	generateShortLocalText: mockGenerateShortLocalText,
}));

vi.mock("$lib/server/services/conversation-drafts", () => ({
	clearConversationDraft: vi.fn(async () => undefined),
	getConversationDraft: vi.fn(async () => null),
}));

vi.mock("$lib/server/services/conversation-summaries", () => ({
	refreshConversationSummary: mockRefreshConversationSummary,
}));

vi.mock("$lib/server/services/memory-judge/dispatch", () => ({
	judgeFinishedTurn: mockJudgeFinishedTurn,
}));

vi.mock("$lib/server/services/knowledge", () => ({
	attachArtifactsToMessage: vi.fn(async () => undefined),
	createGeneratedOutputArtifact: vi.fn(async () => null),
	getArtifactsForUser: vi.fn(async () => []),
	getConversationWorkingSet: vi.fn(async () => []),
	listConversationSourceArtifactIds: vi.fn(async () => []),
	refreshConversationWorkingSet: vi.fn(async () => []),
	upsertWorkCapsule: vi.fn(async () => null),
}));

vi.mock("$lib/server/services/knowledge/store", () => ({
	parseWorkingDocumentMetadata: vi.fn(() => ({})),
}));

vi.mock("$lib/server/services/memory-behavior-log", () => ({
	recordMemoryBehaviorEvent: vi.fn(async () => undefined),
}));

vi.mock("$lib/server/services/memory-maintenance", () => ({
	runUserMemoryMaintenance: mockRunUserMemoryMaintenance,
}));

vi.mock("$lib/server/services/message-evidence", () => ({
	buildAssistantEvidenceSummary: vi.fn(async () => null),
}));

vi.mock("$lib/server/services/task-state", () => ({
	shouldTrackTaskContinuityFromTurn: mockShouldTrackTaskContinuityFromTurn,
	attachContinuityToTaskState: vi.fn(async (_userId, taskState) => taskState),
	getContextDebugState: vi.fn(async () => null),
	getConversationTaskState: vi.fn(async () => null),
	getProjectReferenceContext: vi.fn(async () => null),
	updateTaskStateCheckpoint: vi.fn(async () => null),
}));

vi.mock("$lib/server/services/web-citation-audit", () => ({
	buildWebCitationAudit: vi.fn(() => null),
}));

vi.mock("$lib/server/services/working-document-selection", () => ({
	resolveWorkingDocumentSelection: mockResolveWorkingDocumentSelection,
}));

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

function makeChatFile(params: {
	id: string;
	conversationId: string;
	assistantMessageId: string;
	artifactId: string;
	filename: string;
	mimeType: string;
	sizeBytes: number;
	createdAt: number;
}): ChatFile {
	return {
		...params,
		userId: "user-1",
		storagePath: "/tmp/generated/report.pdf",
		documentFamilyId: null,
		documentFamilyStatus: null,
		documentLabel: null,
		documentRole: null,
		versionNumber: null,
		originConversationId: null,
		originAssistantMessageId: null,
		sourceChatFileId: null,
	};
}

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

describe("runPostTurnTasks", () => {
	beforeAll(async () => {
		// Load the real steps dependency graph during setup, so each test measures
		// post-turn behavior rather than a cold Vitest transform/import.
		await vi.importActual("./finalize-steps");
	});
	beforeEach(() => {
		vi.clearAllMocks();
		mockListMessages.mockResolvedValue([]);
		mockJudgeFinishedTurn.mockResolvedValue({ status: "idle" });
		// Rail-summary seam defaults (a test may override per-case). Reset the
		// implementation too — clearAllMocks only clears call history — so an
		// mockImplementation/mockResolvedValue set by one case never leaks.
		mockGenerateShortLocalText.mockReset();
		mockGenerateShortLocalText.mockResolvedValue(null);
		mockUpdateMessageRailSummary.mockReset();
		mockUpdateMessageRailSummary.mockResolvedValue(undefined);
	});

	it("logs summary refresh failures without rejecting post-turn tasks", async () => {
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		mockRefreshConversationSummary.mockRejectedValueOnce(
			new Error("summary offline"),
		);
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await expect(
			runPostTurnTasks({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				upstreamMessage: "upstream prompt payload",
				userMessage: "normalized user message",
				assistantResponse: "visible assistant response",
				assistantMirrorContent: "assistant mirror text",
				maintenanceReason: "chat_send",
			}),
		).resolves.toBeUndefined();

		expect(mockRefreshConversationSummary).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			userMessage: "normalized user message",
			assistantResponse: "visible assistant response",
		});
		expect(mockRunUserMemoryMaintenance).toHaveBeenCalledWith(
			"user-1",
			"chat_send",
		);
		expect(errorSpy).toHaveBeenCalledWith(
			"[SEND] Conversation summary refresh failed:",
			expect.any(Error),
		);

		errorSpy.mockRestore();
	});

	it("dispatches post-turn memory intake to judgeFinishedTurn with the finished turn", async () => {
		// The tier decision (explicit / marathon / idle), the gate check, the
		// dirty-ledger safety net and the D1/D2 watermark rules all live inside
		// judgeFinishedTurn now — those behaviours are asserted against real logic
		// in memory-judge/dispatch.test.ts. Here we only assert finalize hands the
		// judge the right turn and does not otherwise gate it.
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await runPostTurnTasks({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "upstream prompt payload",
			userMessage: "My company is Acme Studio.",
			userMessageId: "user-message-1",
			assistantResponse: "I will keep that in mind.",
			assistantMirrorContent: "assistant mirror text",
			assistantMessageId: "assistant-message-1",
			workCapsule: {
				workflowSummary: "Finished the brief.",
				taskSummary: "Brief update",
				artifact: { name: "brief.md" },
			},
			maintenanceReason: "chat_send",
		});

		expect(mockJudgeFinishedTurn).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			userMessage: "My company is Acme Studio.",
			userMessageId: "user-message-1",
			assistantMessageId: "assistant-message-1",
			assistantResponse: "I will keep that in mind.",
			assistantMirrorContent: "assistant mirror text",
		});
		// The judge dispatch runs alongside — not instead of — the rest of the
		// post-turn work.
		expect(mockRefreshConversationSummary).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			userMessage: "My company is Acme Studio.",
			assistantResponse: "I will keep that in mind.",
		});
		expect(mockRunUserMemoryMaintenance).toHaveBeenCalledWith(
			"user-1",
			"chat_send",
		);
	});

	it("threads null message ids and defers to the dispatch's mirror-content fallback", async () => {
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await runPostTurnTasks({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "upstream prompt payload",
			userMessage: "Please remember that I prefer concise answers.",
			assistantResponse: "I will keep that in mind.",
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
			startedResetGeneration: 7,
		});

		// Missing user/assistant message ids are normalized to null before the
		// judge sees them (it derives the override sequence from real ids only).
		expect(mockJudgeFinishedTurn).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			userMessage: "Please remember that I prefer concise answers.",
			userMessageId: null,
			assistantMessageId: null,
			assistantResponse: "I will keep that in mind.",
			assistantMirrorContent: "assistant mirror text",
		});
		expect(mockRefreshConversationSummary).toHaveBeenCalledWith(
			expect.objectContaining({
				startedResetGeneration: 7,
			}),
		);
		expect(mockRunUserMemoryMaintenance).toHaveBeenCalledWith(
			"user-1",
			"chat_send",
		);
	});

	it("swallows a failing judge dispatch without rejecting post-turn completion", async () => {
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		mockJudgeFinishedTurn.mockRejectedValueOnce(new Error("judge offline"));
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await expect(
			runPostTurnTasks({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				upstreamMessage: "upstream prompt payload",
				userMessage: "Please remember that I prefer concise answers.",
				userMessageId: "user-message-1",
				assistantResponse: "I will keep that in mind.",
				assistantMirrorContent: "assistant mirror text",
				assistantMessageId: "assistant-message-1",
				maintenanceReason: "chat_send",
			}),
		).resolves.toBeUndefined();

		expect(mockJudgeFinishedTurn).toHaveBeenCalledTimes(1);
		expect(errorSpy).toHaveBeenCalledWith(
			"[MEMORY_JUDGE] Post-turn trigger failed:",
			expect.any(Error),
		);
		// The rest of the post-turn work still ran.
		expect(mockRunUserMemoryMaintenance).toHaveBeenCalledWith(
			"user-1",
			"chat_send",
		);
		errorSpy.mockRestore();
	});

	it("does not block post-turn completion on memory maintenance", async () => {
		let resolveMaintenance: ((value: undefined) => void) | undefined;
		const maintenancePromise = new Promise<undefined>((resolve) => {
			resolveMaintenance = resolve;
		});
		mockRunUserMemoryMaintenance.mockReturnValueOnce(maintenancePromise);
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		let completed = false;
		const postTurn = runPostTurnTasks({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "upstream prompt payload",
			userMessage: "Please remember that I prefer concise answers.",
			assistantResponse: "I will keep that in mind.",
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
		}).then(() => {
			completed = true;
		});

		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(completed).toBe(true);
		expect(mockRunUserMemoryMaintenance).toHaveBeenCalledWith(
			"user-1",
			"chat_send",
		);

		resolveMaintenance?.(undefined);
		await postTurn;
	});

	it("logs asynchronous memory maintenance failures after post-turn completion", async () => {
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		let rejectMaintenance: ((error: Error) => void) | undefined;
		mockRunUserMemoryMaintenance.mockReturnValueOnce(
			new Promise<undefined>((_resolve, reject) => {
				rejectMaintenance = reject;
			}),
		);
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await runPostTurnTasks({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "upstream prompt payload",
			userMessage: "Please remember that I prefer concise answers.",
			assistantResponse: "I will keep that in mind.",
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
		});

		const error = new Error("maintenance failed");
		rejectMaintenance?.(error);
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(errorSpy).toHaveBeenCalledWith(
			"[SEND] Post-turn memory maintenance failed:",
			error,
		);

		errorSpy.mockRestore();
	});

	// Fix 2 (coverage) — end-to-end finalize-steps → rail wiring. The existing
	// cases above all use short replies (< the 200-char skip threshold), so the
	// real rail-summary.ts returns before ever writing back — the rail path was
	// never actually exercised through the gate. This drives a ≥200-char reply
	// through the REAL runPostTurnTasks + rail-summary.ts (control model mocked,
	// per the reviewer's fragility note) and asserts the summary is generated
	// and persisted.
	it("generates and persists a rail summary for a ≥200-char reply through the real finalize-steps gate", async () => {
		mockGenerateShortLocalText.mockResolvedValue(
			"Q3 segment performance recap",
		);
		// Comfortably above RAIL_SUMMARY_MIN_CONTENT_LENGTH (200) so rail-summary
		// does NOT take its short-reply skip.
		const longReply = "S".repeat(250);
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await runPostTurnTasks({
			turnKind: "send",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "upstream prompt payload",
			userMessage: "How did Q3 segments perform?",
			userMessageId: "user-message-1",
			assistantResponse: longReply,
			assistantMirrorContent: longReply,
			assistantMessageId: "assistant-message-1",
			maintenanceReason: "chat_send",
			responseLanguage: "en",
		});

		// The gate fired the rail task, rail-summary.ts saw a ≥200-char reply (no
		// skip), asked the mocked control model, and persisted the headline.
		expect(mockGenerateShortLocalText).toHaveBeenCalledTimes(1);
		expect(mockUpdateMessageRailSummary).toHaveBeenCalledWith(
			"assistant-message-1",
			"Q3 segment performance recap",
		);
	});

	it("hands the conversation's language, named after the reply, to the rail summary", async () => {
		mockGenerateShortLocalText.mockResolvedValue("Heti étrend");
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await runPostTurnTasks({
			turnKind: "stream",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "upstream prompt payload",
			userMessage: "Mikor ultessem el a paradicsompalantakat?",
			assistantResponse: "S".repeat(250),
			assistantMirrorContent: "S".repeat(250),
			assistantMessageId: "assistant-message-1",
			maintenanceReason: "chat_stream",
			responseLanguage: "hu",
		});

		expect(mockGenerateShortLocalText).toHaveBeenCalledWith(
			expect.objectContaining({ language: "hu" }),
		);
	});

	// Fix 1 (data-loss race) — locks the ordering invariant at the tail level:
	// the rail-summary metadata write (an unsynchronized metadataJson RMW, same
	// as evidence/webCitationAudit) must not run until the evidence write has
	// committed. Here the evidence write is modeled by evidenceWriteBarrier; the
	// rail write is proven to land strictly after it releases.
	it("holds the rail-summary write until the evidence barrier resolves (Fix 1 ordering)", async () => {
		mockGenerateShortLocalText.mockResolvedValue("Ordered headline");
		const order: string[] = [];
		mockUpdateMessageRailSummary.mockImplementation(async () => {
			order.push("rail");
		});
		let releaseEvidence!: () => void;
		const evidenceWriteBarrier = new Promise<void>((resolve) => {
			releaseEvidence = () => {
				order.push("evidence");
				resolve();
			};
		});
		const longReply = "S".repeat(250);
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		const done = runPostTurnTasks({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "upstream prompt payload",
			userMessage: "How did Q3 segments perform?",
			userMessageId: "user-message-1",
			assistantResponse: longReply,
			assistantMirrorContent: longReply,
			assistantMessageId: "assistant-message-1",
			maintenanceReason: "chat_send",
			evidenceWriteBarrier,
		});

		await flushMicrotasks();
		// The evidence write is still in flight — the rail write must not land.
		expect(mockUpdateMessageRailSummary).not.toHaveBeenCalled();

		releaseEvidence();
		await done;

		// Once evidence has committed, the rail write runs — observing it.
		expect(mockUpdateMessageRailSummary).toHaveBeenCalledWith(
			"assistant-message-1",
			"Ordered headline",
		);
		expect(order).toEqual(["evidence", "rail"]);
	});
});

describe("finalizeChatTurn", () => {
	const linkageParams = () => ({
		turnKind: "stream" as const,
		responseLanguage: "en" as const,
		userId: "user-1",
		conversationId: "conv-1",
		userMessageContent: "Make a file",
		persistUserMessage: true,
		normalizedMessage: "Make a file",
		upstreamMessage: "Make a file",
		assistantResponse: "Done",
		assistantMetadata: {},
		attachmentIds: [],
		activeDocumentArtifactId: null,
		contextStatus: null,
		initialTaskState: null,
		initialContextDebug: null,
		analytics: null,
		assistantMirrorContent: "Done",
		maintenanceReason: "chat_stream" as const,
	});

	it.each(["stream", "send"] as const)(
		"links a successful retry and keeps its dismissed failure hidden before %s heavy projection",
		async (turnKind) => {
			const { db } = await import("$lib/server/db");
			const schema = await import("$lib/server/db/schema");
			const {
				listConversationFileProductionJobs,
				listConversationGeneratedFiles,
			} = await import("../file-production/read-model");
			const { assignFileProductionJobsToAssistantMessage } = await import(
				"../file-production/job-links"
			);
			const { dismissFileProductionJob } = await import("../file-production");
			const { finalizeChatTurn } = await import("./finalize");
			const userId = randomUUID(),
				conversationId = randomUUID(),
				assistantId = randomUUID(),
				otherUserId = randomUUID(),
				otherConversationId = randomUUID(),
				otherAssistantId = randomUUID();
			await db.insert(schema.users).values({
				id: userId,
				email: `${userId}@example.com`,
				passwordHash: "hash",
			});
			await db
				.insert(schema.conversations)
				.values({ id: conversationId, userId, title: "Files" });
			await db.insert(schema.messages).values({
				id: assistantId,
				conversationId,
				role: "assistant",
				content: "Done",
			});
			await db.insert(schema.users).values({
				id: otherUserId,
				email: `${otherUserId}@example.com`,
				passwordHash: "hash",
			});
			await db
				.insert(schema.conversations)
				.values({ id: otherConversationId, userId, title: "Other" });
			await db.insert(schema.messages).values({
				id: otherAssistantId,
				conversationId,
				role: "assistant",
				content: "Earlier reply",
			});
			const ids = {
				current: randomUUID(),
				concurrentForeign: randomUUID(),
				old: randomUUID(),
				exported: randomUUID(),
				assigned: randomUUID(),
				otherOwner: randomUUID(),
				otherConversation: randomUUID(),
			};
			for (const [kind, id] of Object.entries(ids)) {
				const fileUserId = kind === "otherOwner" ? otherUserId : userId;
				const fileConversationId =
					kind === "otherConversation" ? otherConversationId : conversationId;
				await db.insert(schema.fileProductionJobs).values({
					id,
					userId: fileUserId,
					conversationId: fileConversationId,
					assistantMessageId: kind === "assigned" ? otherAssistantId : null,
					title: kind,
					status: "succeeded",
					origin: kind === "exported" ? "artifact_export" : "unified_produce",
				});
				await db.insert(schema.chatGeneratedFiles).values({
					id: `file-${id}`,
					userId: fileUserId,
					conversationId: fileConversationId,
					assistantMessageId: null,
					filename: `${kind}.md`,
					mimeType: "text/markdown",
					sizeBytes: 5,
					storagePath: `${id}.md`,
				});
				await db.insert(schema.fileProductionJobFiles).values({
					id: `link-${id}`,
					jobId: id,
					chatGeneratedFileId: `file-${id}`,
					sortOrder: 0,
				});
			}
			const failedJobId = randomUUID();
			await db.insert(schema.fileProductionJobs).values({
				id: failedJobId,
				userId,
				conversationId,
				title: "First attempt",
				status: "failed",
				origin: "unified_produce",
			});
			await dismissFileProductionJob({ userId, jobId: failedJobId });
			mockCreateMessage.mockImplementation(async (_conversationId, role) =>
				makeChatMessage(
					role === "assistant" ? assistantId : randomUUID(),
					role,
					"Done",
				),
			);
			const heavy = createDeferred<{
				activeWorkingSet: [];
				taskState: null;
				contextDebug: null;
				workCapsule: undefined;
			}>();
			const atProjection = createDeferred<void>();
			const atReceipt = createDeferred<void>();
			let projectedFiles: string[] = [],
				receiptFiles: string[] = [];
			mockPersistAssistantTurnState.mockImplementationOnce(async () => {
				projectedFiles = (
					await listConversationGeneratedFiles(conversationId)
				).map((file) => file.id);
				atProjection.resolve();
				return heavy.promise;
			});
			const assign = vi.fn(assignFileProductionJobsToAssistantMessage);
			const sync = vi.fn(async () => undefined);
			const completion = finalizeChatTurn({
				...linkageParams(),
				turnKind,
				userId,
				conversationId,
				generatedOutputReconciliation: {
					fileProductionToolCalls: [
						{
							name: "produce_file",
							input: {},
							status: "failed",
							metadata: { jobId: failedJobId, jobStatus: "failed" },
						},
						{
							name: "produce_file",
							input: {},
							status: "done",
							metadata: { jobId: ids.current },
						},
					],
					getFileProductionJobs: listConversationFileProductionJobs,
					assignFileProductionJobsToAssistantMessage: assign,
					syncGeneratedFilesToMemory: sync,
					getChatFilesForAssistantMessage: async () =>
						(await listConversationGeneratedFiles(conversationId))
							.filter((file) => file.assistantMessageId === assistantId)
							.map((file) => ({
								...file,
								assistantMessageId: file.assistantMessageId ?? null,
								artifactId: file.artifactId ?? null,
								userId,
								storagePath: "unused",
							})),
				},
				onDurableReceiptReady: async () => {
					receiptFiles = (
						await listConversationGeneratedFiles(conversationId)
					).map((file) => file.id);
					atReceipt.resolve();
				},
			});
			try {
				await Promise.race([
					turnKind === "stream" ? atReceipt.promise : atProjection.promise,
					completion,
				]);
				expect(turnKind === "stream" ? receiptFiles : projectedFiles).toEqual([
					`file-${ids.current}`,
				]);
				const jobs = await db
					.select()
					.from(schema.fileProductionJobs)
					.where(eq(schema.fileProductionJobs.conversationId, conversationId));
				expect(
					jobs.find((job) => job.id === ids.current)?.assistantMessageId,
				).toBe(assistantId);
				expect(jobs.find((job) => job.id === failedJobId)).toMatchObject({
					assistantMessageId: assistantId,
					dismissed: true,
				});
				expect(
					(
						await listConversationFileProductionJobs(userId, conversationId)
					).map((job) => job.id),
				).not.toContain(failedJobId);
				for (const job of jobs.filter(
					(job) => job.id !== ids.current && job.id !== failedJobId,
				)) {
					expect(job.assistantMessageId).toBe(
						job.id === ids.assigned ? otherAssistantId : null,
					);
				}
				expect(assign).toHaveBeenCalledTimes(1);
				expect(assign).toHaveBeenCalledWith(
					userId,
					conversationId,
					assistantId,
					[failedJobId, ids.current],
				);
			} finally {
				heavy.resolve({
					activeWorkingSet: [],
					taskState: null,
					contextDebug: null,
					workCapsule: undefined,
				});
				try {
					const result = await completion;
					if (turnKind === "send")
						expect(result.generatedFiles.map((file) => file.id)).toEqual([
							`file-${ids.current}`,
						]);
					expect(sync).toHaveBeenCalledTimes(1);
				} finally {
					await db
						.delete(schema.conversations)
						.where(eq(schema.conversations.id, otherConversationId));
					await db
						.delete(schema.conversations)
						.where(eq(schema.conversations.id, conversationId));
					await db.delete(schema.users).where(eq(schema.users.id, userId));
					await db.delete(schema.users).where(eq(schema.users.id, otherUserId));
				}
			}
		},
	);

	it("holds the durable receipt until assignment completes", async () => {
		const { finalizeChatTurn } = await import("./finalize");
		const held = createDeferred<void>(),
			entered = createDeferred<void>();
		const receipt = vi.fn();
		const completion = finalizeChatTurn({
			...linkageParams(),
			onDurableReceiptReady: receipt,
			generatedOutputReconciliation: {
				fileProductionToolCalls: [
					{
						name: "produce_file",
						input: {},
						status: "done",
						metadata: { jobId: "new" },
					},
				],
				getFileProductionJobs: async () => [{ id: "new", files: [] }],
				assignFileProductionJobsToAssistantMessage: async () => {
					entered.resolve();
					await held.promise;
				},
			},
		});
		await entered.promise;
		try {
			expect(receipt).not.toHaveBeenCalled();
		} finally {
			held.resolve();
			await completion;
		}
		expect(receipt).toHaveBeenCalledTimes(1);
	});

	it.each([
		["stream", "selection"],
		["send", "selection"],
		["stream", "assignment"],
		["send", "assignment"],
		["stream", "file read"],
		["send", "file read"],
	] as const)(
		"%s withholds receipt on critical %s failure",
		async (turnKind, step) => {
			const { finalizeChatTurn } = await import("./finalize");
			const failure = new Error(`${step} offline`),
				receipt = vi.fn();
			await expect(
				finalizeChatTurn({
					...linkageParams(),
					turnKind,
					onDurableReceiptReady: receipt,
					generatedOutputReconciliation: {
						fileProductionToolCalls: [
							{
								name: "produce_file",
								input: {},
								status: "done",
								metadata: { jobId: "new" },
							},
						],
						getFileProductionJobs: async () => {
							if (step === "selection") throw failure;
							return [{ id: "new", files: [] }];
						},
						assignFileProductionJobsToAssistantMessage: async () => {
							if (step === "assignment") throw failure;
						},
						getChatFilesForAssistantMessage: async () => {
							if (step === "file read") throw failure;
							return [];
						},
					},
				}),
			).rejects.toThrow(failure);
			expect(receipt).not.toHaveBeenCalled();
		},
	);

	beforeEach(() => {
		vi.clearAllMocks();
		mockCreateMessage.mockReset();
		mockCreateMessage.mockImplementation(
			async (
				_conversationId: string,
				role: "user" | "assistant",
			): Promise<ChatMessage> =>
				makeChatMessage(
					`${role}-message`,
					role,
					role === "user" ? "user message" : "assistant response",
				),
		);
		mockPersistUserTurnAttachments.mockReset();
		mockPersistUserTurnAttachments.mockResolvedValue(undefined);
		mockPersistAssistantTurnState.mockReset();
		mockPersistAssistantTurnState.mockResolvedValue({
			activeWorkingSet: [],
			taskState: null,
			contextDebug: null,
			workCapsule: {},
		});
		mockPersistAssistantEvidence.mockReset();
		mockPersistAssistantEvidence.mockResolvedValue(undefined);
		mockRunPostTurnTasks.mockReset();
		mockRunPostTurnTasks.mockResolvedValue(undefined);
		mockRecordAssistantTurnAnalytics.mockReset();
		mockRecordAssistantTurnAnalytics.mockResolvedValue(undefined);
		mockRecordToolCallActivityEvents.mockReset();
		mockRecordToolCallActivityEvents.mockResolvedValue(undefined);
		mockRecordSkillUseActivityEvent.mockReset();
		mockRecordSkillUseActivityEvent.mockResolvedValue(undefined);
		mockRecordTurnOriginActivityEvent.mockReset();
		mockRecordTurnOriginActivityEvent.mockResolvedValue(undefined);
	});

	it("registers the finalized reply's inline picture selections before publishing its durable identity", async () => {
		const { finalizeChatTurn } = await import("./finalize");
		const segments = [
			{
				type: "tool_call" as const,
				name: "image_search",
				status: "done" as const,
				input: { query: "market" },
			},
		];
		const answer = "A reference picture";
		await finalizeChatTurn({
			turnKind: "stream",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "Market",
			persistUserMessage: true,
			normalizedMessage: "Market",
			upstreamMessage: "Market",
			assistantResponse: answer,
			assistantMetadata: {},
			serverSegments: segments,
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: null,
			assistantMirrorContent: answer,
			maintenanceReason: "chat_stream",
			onDurableReceiptReady: () => {
				expect(mockRecordReplyImages).toHaveBeenCalledWith(
					"assistant-message",
					answer,
					segments,
				);
			},
		});
		expect(mockRecordReplyImages).toHaveBeenCalledTimes(1);
	});

	it("invokes onDurableReceiptReady with message ids before the deferred projection resolves, then keeps running it in the background — no promise or task-starting function comes back to the caller", async () => {
		const deferredTurnState = createDeferred<{
			activeWorkingSet: [];
			taskState: null;
			contextDebug: null;
			workCapsule: undefined;
		}>();
		// Hold the assistant turn-state step open so the deferred projection
		// cannot progress until the test resolves it.
		mockPersistAssistantTurnState.mockReturnValueOnce(
			deferredTurnState.promise,
		);
		const { finalizeChatTurn } = await import("./finalize");

		let receipt:
			| { userMessage?: { id: string }; assistantMessage: { id: string } }
			| undefined;
		const completion = await finalizeChatTurn({
			turnKind: "stream",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "user message",
			persistUserMessage: true,
			normalizedMessage: "user message",
			upstreamMessage: "upstream message",
			assistantResponse: "assistant response",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: null,
			assistantMirrorContent: "assistant response",
			maintenanceReason: "chat_stream",
			// finalizeChatTurn invokes and awaits this itself — it never hands the
			// caller a promise or a task-starting function to schedule.
			onDurableReceiptReady: (r) => {
				receipt = r;
			},
		});

		// finalize's own returned promise settles once the receipt hook has run
		// and the (still-blocked) background projection has lost its race
		// against a single tick — see waitOneTick in finalize.ts.
		expect(receipt?.userMessage?.id).toBe("user-message");
		expect(receipt?.assistantMessage.id).toBe("assistant-message");
		expect(completion.userMessage?.id).toBe("user-message");
		expect(completion.assistantMessage?.id).toBe("assistant-message");
		expect(completion.turnState).toBeNull();
		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				userMessageId: "user-message",
				assistantMessageId: "assistant-message",
			}),
		);
		expect(mockRunPostTurnTasks).not.toHaveBeenCalled();

		deferredTurnState.resolve({
			activeWorkingSet: [],
			taskState: null,
			contextDebug: null,
			workCapsule: undefined,
		});
		await flushMicrotasks();

		expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: "user-1",
				conversationId: "conv-1",
				assistantMessageId: "assistant-message",
			}),
		);
	});

	// The page that started a turn may be long gone when it ends: naming the
	// conversation cannot wait for it, nor for any other post-turn step.
	it.each([
		["a stream turn", "stream", true],
		["a send turn", "send", true],
		["a stopped stream turn, which skips the turn state", "stream", false],
	] as const)(
		"names the conversation after %s, before the slower steps finish",
		async (_label, turnKind, persistTurnState) => {
			mockPersistAssistantTurnState.mockReturnValue(new Promise(() => {}));
			const { finalizeChatTurn } = await import("./finalize");

			void finalizeChatTurn({
				turnKind,
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: { evidenceStatus: "pending" },
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: null,
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_stream",
				persistTurnState,
			});
			await flushMicrotasks();

			expect(mockNameConversationAfterTurn).toHaveBeenCalledTimes(1);
			expect(mockNameConversationAfterTurn).toHaveBeenCalledWith({
				turnKind,
				userId: "user-1",
				conversationId: "conv-1",
			});
		},
	);

	it("passes the turn's resolved language from finalizeChatTurn to the post-turn tail", async () => {
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "send",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "user message",
			persistUserMessage: true,
			normalizedMessage: "user message",
			upstreamMessage: "upstream message",
			assistantResponse: "assistant response",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: null,
			assistantMirrorContent: "assistant response",
			maintenanceReason: "chat_send",
			responseLanguage: "hu",
		});
		await flushMicrotasks();

		expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
			expect.objectContaining({ responseLanguage: "hu" }),
		);
	});

	it("reconciles new generated outputs during turn completion", async () => {
		const assignGeneratedOutputJobs = vi.fn(async () => undefined);
		const syncGeneratedFilesToMemory = vi.fn(async () => undefined);
		const getGeneratedFilesForAssistantMessage = vi.fn(async () => [
			makeChatFile({
				id: "file-new",
				conversationId: "conv-1",
				assistantMessageId: "assistant-message",
				artifactId: "artifact-generated",
				filename: "report.pdf",
				mimeType: "application/pdf",
				sizeBytes: 456,
				createdAt: 1_777_140_200,
			}),
		]);
		const { finalizeChatTurn } = await import("./finalize");

		const completion = await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "Create a report",
			persistUserMessage: true,
			normalizedMessage: "Create a report",
			upstreamMessage: "Create a report",
			assistantResponse: "Done.",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 2,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "Done.",
			maintenanceReason: "chat_send",
			generatedOutputReconciliation: {
				fileProductionToolCalls: [
					{
						name: "produce_file",
						input: {},
						status: "done",
						metadata: { jobId: "job-new" },
					},
				],
				getFileProductionJobs: vi.fn(async () => [
					{ id: "job-existing", files: [{ id: "file-existing" }] },
					{ id: "job-new", files: [{ id: "file-new" }] },
				]),
				assignFileProductionJobsToAssistantMessage: assignGeneratedOutputJobs,
				syncGeneratedFilesToMemory,
				getChatFilesForAssistantMessage: getGeneratedFilesForAssistantMessage,
			},
		});

		expect(assignGeneratedOutputJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"assistant-message",
			["job-new"],
		);
		expect(syncGeneratedFilesToMemory).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			assistantMessageId: "assistant-message",
			fileIds: ["file-new"],
			assistantResponse: "Done.",
		});
		expect(completion.generatedFiles).toEqual([
			expect.objectContaining({
				id: "file-new",
				assistantMessageId: "assistant-message",
				filename: "report.pdf",
			}),
		]);
	});

	// A write proposed mid-turn has no message id until the turn knows it, and
	// the page reads its pending writes the moment the terminal frame lands. A
	// row still unstamped then belongs to no message: its card disappears until
	// a reload. So the stamp goes out before the frame, ahead of the slow steps.
	it("stamps this turn's pending writes before the terminal receipt, without waiting for the turn state", async () => {
		const calls: string[] = [];
		const assignPendingWrites = vi.fn(async () => {
			calls.push("stamped");
		});
		mockPersistAssistantTurnState.mockReturnValue(new Promise(() => {}));
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "stream",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "user message",
			persistUserMessage: true,
			normalizedMessage: "user message",
			upstreamMessage: "upstream message",
			assistantResponse: "assistant response",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: null,
			assistantMirrorContent: "assistant response",
			maintenanceReason: "chat_stream",
			generatedOutputReconciliation: {
				pendingWriteIdsAtStart: new Set(["pw-existing"]),
				getPendingWrites: vi.fn(async () => [
					{ id: "pw-existing" },
					{ id: "pw-new" },
				]) as never,
				assignPendingWritesToAssistantMessage: assignPendingWrites,
			},
			onDurableReceiptReady: () => {
				calls.push("receipt");
			},
		});

		expect(calls).toEqual(["stamped", "receipt"]);
		expect(assignPendingWrites).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"assistant-message",
			["pw-new"],
		);
	});

	it("still stamps the pending writes when the file reconciliation fails", async () => {
		const assignPendingWrites = vi.fn(async () => undefined);
		const { finalizeChatTurn } = await import("./finalize");

		await expect(
			finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: { evidenceStatus: "pending" },
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: null,
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
				generatedOutputReconciliation: {
					fileProductionToolCalls: [
						{
							name: "produce_file",
							input: {},
							status: "failed",
							metadata: { jobId: "new" },
						},
					],

					getFileProductionJobs: vi.fn(async () => {
						throw new Error("job ledger down");
					}),
					pendingWriteIdsAtStart: new Set<string>(),
					getPendingWrites: vi.fn(async () => [{ id: "pw-new" }]) as never,
					assignPendingWritesToAssistantMessage: assignPendingWrites,
				},
			}),
		).rejects.toThrow("job ledger down");

		expect(assignPendingWrites).toHaveBeenCalledTimes(1);
	});

	it("reconciles new pending writes during turn completion, stamping only the new ids", async () => {
		const assignPendingWrites = vi.fn(async () => undefined);
		const getPendingWrites = vi.fn(async () => [
			{ id: "pw-existing" },
			{ id: "pw-new" },
		]);
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "Save this to Nextcloud",
			persistUserMessage: true,
			normalizedMessage: "Save this to Nextcloud",
			upstreamMessage: "Save this to Nextcloud",
			assistantResponse: "Done.",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 2,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "Done.",
			maintenanceReason: "chat_send",
			generatedOutputReconciliation: {
				getFileProductionJobs: vi.fn(async () => []),
				getChatFilesForAssistantMessage: vi.fn(async () => []),
				pendingWriteIdsAtStart: new Set(["pw-existing"]),
				getPendingWrites,
				assignPendingWritesToAssistantMessage: assignPendingWrites,
			},
		});

		expect(assignPendingWrites).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"assistant-message",
			["pw-new"],
		);
	});

	it("skips pending-write reconciliation entirely when pendingWriteIdsAtStart is not provided (no-op, existing callers stay unaffected)", async () => {
		const getPendingWrites = vi.fn(async () => []);
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "hi",
			persistUserMessage: true,
			normalizedMessage: "hi",
			upstreamMessage: "hi",
			assistantResponse: "Done.",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 2,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "Done.",
			maintenanceReason: "chat_send",
			generatedOutputReconciliation: {
				getFileProductionJobs: vi.fn(async () => []),
				getChatFilesForAssistantMessage: vi.fn(async () => []),
				getPendingWrites,
			},
		});

		expect(getPendingWrites).not.toHaveBeenCalled();
	});

	// A reply that asked the person is saved as a paused segment: its question
	// (written mid-turn, with no message id) is tied to the row that asked it, with
	// what the resume needs, before the terminal frame names it.
	describe("a reply that paused to ask", () => {
		const capture: AskResumeCapture = {
			v: 1,
			messages: [
				{ role: "assistant", content: [{ type: "text", text: "Which one?" }] },
			],
			results: [],
		};
		const pausedTurn = {
			turnKind: "stream" as const,
			responseLanguage: "en" as const,
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "user message",
			persistUserMessage: true,
			normalizedMessage: "user message",
			upstreamMessage: "upstream message",
			assistantResponse: "Which one?",
			assistantMetadata: { evidenceStatus: "pending" as const },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: null,
			assistantMirrorContent: "Which one?",
			maintenanceReason: "chat_stream" as const,
			ask: { pause: { questionId: "q-1", capture } },
		};

		beforeEach(() => {
			mockStampAskQuestion.mockReset();
			mockStampAskQuestion.mockResolvedValue(true);
		});

		it("stamps the paused question with its message id and capture before the receipt, without waiting for the turn state", async () => {
			const calls: string[] = [];
			mockCreateMessage.mockImplementation(
				async (
					_conversationId: string,
					role: "user" | "assistant",
				): Promise<ChatMessage> => {
					calls.push(`create ${role}`);
					return makeChatMessage(`${role}-message`, role, "text");
				},
			);
			mockStampAskQuestion.mockImplementation(async () => {
				calls.push("stamp");
				return true;
			});
			mockPersistAssistantTurnState.mockReturnValue(new Promise(() => {}));
			const { finalizeChatTurn } = await import("./finalize");
			let receipt: FinalizeChatTurnDurableReceipt | undefined;

			await finalizeChatTurn({
				...pausedTurn,
				onDurableReceiptReady: (r) => {
					calls.push("receipt");
					receipt = r;
				},
			});

			expect(calls).toEqual([
				"create user",
				"create assistant",
				"stamp",
				"receipt",
			]);
			expect(mockStampAskQuestion).toHaveBeenCalledTimes(1);
			expect(mockStampAskQuestion).toHaveBeenCalledWith({
				userId: "user-1",
				questionId: "q-1",
				assistantMessageId: "assistant-message",
				capture,
			});
			expect(receipt?.waitingQuestionId).toBe("q-1");
		});

		it("finishes the turn when the stamp fails, and names no question", async () => {
			const logged = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				mockStampAskQuestion.mockRejectedValue(
					new Error("FOREIGN KEY constraint failed"),
				);
				const { finalizeChatTurn } = await import("./finalize");
				let receipt: FinalizeChatTurnDurableReceipt | undefined;

				const result = await finalizeChatTurn({
					...pausedTurn,
					onDurableReceiptReady: (r) => {
						receipt = r;
					},
				});

				expect(result.assistantMessage?.id).toBe("assistant-message");
				expect(receipt?.assistantMessage.id).toBe("assistant-message");
				expect(receipt).not.toHaveProperty("waitingQuestionId");
				expect(logged).toHaveBeenCalledWith(
					expect.stringContaining("paused question"),
					expect.objectContaining({
						conversationId: "conv-1",
						questionId: "q-1",
						assistantMessageId: "assistant-message",
					}),
				);
			} finally {
				logged.mockRestore();
			}
		});

		it("names no question when the stamp changed no row", async () => {
			// the question was already discarded, or already stamped
			mockStampAskQuestion.mockResolvedValue(false);
			const { finalizeChatTurn } = await import("./finalize");
			let receipt: FinalizeChatTurnDurableReceipt | undefined;

			await finalizeChatTurn({
				...pausedTurn,
				onDurableReceiptReady: (r) => {
					receipt = r;
				},
			});

			expect(mockStampAskQuestion).toHaveBeenCalledTimes(1);
			expect(receipt?.assistantMessage.id).toBe("assistant-message");
			expect(receipt).not.toHaveProperty("waitingQuestionId");
		});

		it("stamps nothing for a turn that did not pause", async () => {
			const { ask: _ask, ...unpaused } = pausedTurn;
			const { finalizeChatTurn } = await import("./finalize");
			let receipt: FinalizeChatTurnDurableReceipt | undefined;

			await finalizeChatTurn({
				...unpaused,
				onDurableReceiptReady: (r) => {
					receipt = r;
				},
			});

			expect(mockStampAskQuestion).not.toHaveBeenCalled();
			expect(receipt).not.toHaveProperty("waitingQuestionId");
		});

		it("stamps nothing when the message that asked was not saved", async () => {
			mockCreateMessage.mockImplementation(
				async (
					_conversationId: string,
					role: "user" | "assistant",
				): Promise<ChatMessage> => {
					if (role === "assistant") throw new Error("disk full");
					return makeChatMessage("user-message", role, "text");
				},
			);
			const { finalizeChatTurn } = await import("./finalize");

			await expect(finalizeChatTurn(pausedTurn)).rejects.toThrow(
				"required message identities",
			);

			expect(mockStampAskQuestion).not.toHaveBeenCalled();
		});
	});

	// The segment that carries a reply on from the person's answer settles the
	// question it answers, and writes the answer into the ask call of the row that
	// asked, before the terminal frame: the page reads its questions when the frame
	// lands, and a card must not come back for a question the reply has answered.
	describe("a reply that carries on from an answer", () => {
		const capture: AskResumeCapture = {
			v: 1,
			messages: [
				{
					role: "assistant",
					content: [{ type: "text", text: "And the finish?" }],
				},
			],
			results: [],
		};
		const resume = {
			questionId: "q-1",
			claim: "claim-1",
			askedMessageId: "asst-0",
			askToolCallId: "call-ask",
			answerDigest: {
				outputSummary: "The user picked: Grey",
				resultDigest: "answers:\n- Which colour?: Grey",
			},
		};
		const segment = {
			turnKind: "stream" as const,
			responseLanguage: "en" as const,
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "user message",
			// the person's message is stored already and is not saved again
			persistUserMessage: false,
			normalizedMessage: "user message",
			upstreamMessage: "upstream message",
			assistantResponse: "Here is the plan.",
			assistantMetadata: { evidenceStatus: "pending" as const },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: null,
			assistantMirrorContent: "Here is the plan.",
			maintenanceReason: "chat_stream" as const,
			ask: { resume },
		};

		beforeEach(() => {
			mockSettleAskQuestion.mockReset();
			mockSettleAskQuestion.mockResolvedValue({ id: "q-1" });
			mockUpdateAssistantToolCallResult.mockReset();
			mockUpdateAssistantToolCallResult.mockResolvedValue(true);
			mockStampAskQuestion.mockReset();
			mockStampAskQuestion.mockResolvedValue(true);
		});

		it("settles the question and writes the answer into the asking row's tool call before the receipt", async () => {
			const calls: string[] = [];
			mockCreateMessage.mockImplementation(
				async (
					_conversationId: string,
					role: "user" | "assistant",
				): Promise<ChatMessage> => {
					calls.push(`create ${role}`);
					return makeChatMessage(`${role}-message`, role, "text");
				},
			);
			mockSettleAskQuestion.mockImplementation(async () => {
				calls.push("settle");
				return { id: "q-1" };
			});
			mockUpdateAssistantToolCallResult.mockImplementation(async () => {
				calls.push("write answer");
				return true;
			});
			// the turn state is held open: the receipt does not wait for it
			mockPersistAssistantTurnState.mockReturnValue(new Promise(() => {}));
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				...segment,
				onDurableReceiptReady: () => {
					calls.push("receipt");
				},
			});

			expect(calls).toEqual([
				"create assistant",
				"settle",
				"write answer",
				"receipt",
			]);
			// the claim that won the answer is the one that settles it
			expect(mockSettleAskQuestion).toHaveBeenCalledWith({
				userId: "user-1",
				questionId: "q-1",
				claim: "claim-1",
			});
			// the ask's call is named by its id, its tool and its question: another
			// tool's call or a refused card may share the id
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

		it("settles the answered question first and stamps the new one after it, when the reply asks again", async () => {
			const calls: string[] = [];
			mockSettleAskQuestion.mockImplementation(async () => {
				calls.push("settle");
				return { id: "q-1" };
			});
			mockUpdateAssistantToolCallResult.mockImplementation(async () => {
				calls.push("write answer");
				return true;
			});
			mockStampAskQuestion.mockImplementation(async () => {
				calls.push("stamp");
				return true;
			});
			const { finalizeChatTurn } = await import("./finalize");
			let receipt: FinalizeChatTurnDurableReceipt | undefined;

			await finalizeChatTurn({
				...segment,
				ask: { resume, pause: { questionId: "q-2", capture } },
				onDurableReceiptReady: (r) => {
					calls.push("receipt");
					receipt = r;
				},
			});

			expect(calls).toEqual(["settle", "write answer", "stamp", "receipt"]);
			expect(mockStampAskQuestion).toHaveBeenCalledWith({
				userId: "user-1",
				questionId: "q-2",
				assistantMessageId: "assistant-message",
				capture,
			});
			expect(receipt?.waitingQuestionId).toBe("q-2");
		});

		it("finishes the turn when the settle or the write throws, logging it, and still tries the other", async () => {
			const logged = vi.spyOn(console, "error").mockImplementation(() => {});
			try {
				mockSettleAskQuestion.mockRejectedValue(
					new Error("database is locked"),
				);
				mockUpdateAssistantToolCallResult.mockRejectedValue(
					new Error("disk full"),
				);
				const { finalizeChatTurn } = await import("./finalize");
				let receipt: FinalizeChatTurnDurableReceipt | undefined;

				const result = await finalizeChatTurn({
					...segment,
					onDurableReceiptReady: (r) => {
						receipt = r;
					},
				});

				expect(result.assistantMessage?.id).toBe("assistant-message");
				expect(receipt?.assistantMessage.id).toBe("assistant-message");
				// each was tried, and each failure is in the log with what it was about
				expect(mockSettleAskQuestion).toHaveBeenCalledTimes(1);
				expect(mockUpdateAssistantToolCallResult).toHaveBeenCalledTimes(1);
				expect(logged).toHaveBeenCalledWith(
					expect.stringContaining("settle"),
					expect.objectContaining({
						conversationId: "conv-1",
						questionId: "q-1",
					}),
				);
				expect(logged).toHaveBeenCalledWith(
					expect.stringContaining("answer"),
					expect.objectContaining({
						conversationId: "conv-1",
						messageId: "asst-0",
						callId: "call-ask",
					}),
				);
			} finally {
				logged.mockRestore();
			}
		});

		it("still writes the answer, and still stamps, when the question was no longer the claim's to settle", async () => {
			// a settle that changed nothing: the claim was superseded
			mockSettleAskQuestion.mockResolvedValue(null);
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				...segment,
				ask: { resume, pause: { questionId: "q-2", capture } },
			});

			expect(mockUpdateAssistantToolCallResult).toHaveBeenCalledTimes(1);
			expect(mockStampAskQuestion).toHaveBeenCalledTimes(1);
		});

		it("settles nothing when the segment was not saved", async () => {
			mockCreateMessage.mockImplementation(
				async (
					_conversationId: string,
					role: "user" | "assistant",
				): Promise<ChatMessage> => {
					if (role === "assistant") throw new Error("disk full");
					return makeChatMessage("user-message", role, "text");
				},
			);
			const { finalizeChatTurn } = await import("./finalize");

			await expect(finalizeChatTurn(segment)).rejects.toThrow(
				"required message identities",
			);

			expect(mockSettleAskQuestion).not.toHaveBeenCalled();
			expect(mockUpdateAssistantToolCallResult).not.toHaveBeenCalled();
		});

		it("settles nothing for a turn that does not carry a reply on", async () => {
			const { ask: _ask, ...plain } = segment;
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn(plain);

			expect(mockSettleAskQuestion).not.toHaveBeenCalled();
			expect(mockUpdateAssistantToolCallResult).not.toHaveBeenCalled();
		});
	});

	it("keeps the pictures a user message carried beside its uploads in the message's metadata, and nothing extra for one that carried none", async () => {
		mockCreateMessage.mockImplementation(
			async (
				_conversationId: string,
				role: "user" | "assistant",
			): Promise<ChatMessage> =>
				makeChatMessage(`${role}-message`, role, "text"),
		);
		const { finalizeChatTurn } = await import("./finalize");
		const base = {
			turnKind: "send" as const,
			responseLanguage: "en" as const,
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "Make it warmer",
			persistUserMessage: true,
			normalizedMessage: "Make it warmer",
			upstreamMessage: "Make it warmer",
			assistantResponse: "Done.",
			assistantMetadata: { evidenceStatus: "pending" as const },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 1,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "",
			maintenanceReason: "chat_send" as const,
		};
		const userPictures = {
			refs: [{ imageFileId: "file-1", number: 1, name: "Rug" }],
			open: { imageFileId: "file-2", name: "Cosy living room" },
			marks: {
				imageFileId: "file-2",
				markedFileId: "file-3",
				letters: ["A" as const],
			},
		};

		await finalizeChatTurn({ ...base, userPictures });

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"user",
			"Make it warmer",
			undefined,
			undefined,
			{ pictures: userPictures },
		);

		mockCreateMessage.mockClear();
		await finalizeChatTurn(base);
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"user",
			"Make it warmer",
		);
	});

	it("persists completed control-only turns with empty visible assistant text", async () => {
		mockCreateMessage.mockImplementation(
			async (
				_conversationId: string,
				role: "user" | "assistant",
			): Promise<ChatMessage> =>
				makeChatMessage(
					`${role}-message`,
					role,
					role === "user" ? "normalized user message" : "",
				),
		);
		const { finalizeChatTurn } = await import("./finalize");

		const completion = await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "normalized user message",
			persistUserMessage: true,
			normalizedMessage: "normalized user message",
			upstreamMessage: "upstream prompt payload",
			assistantResponse: "",
			assistantMetadata: {
				evidenceStatus: "pending",
				skillDrafts: [{ id: "draft-1" } as never],
			},
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 0,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "",
			maintenanceReason: "chat_send",
		});

		expect(completion.assistantMessage).toEqual(
			expect.objectContaining({
				id: "assistant-message",
				role: "assistant",
				content: "",
			}),
		);
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"",
			undefined,
			undefined,
			expect.objectContaining({
				skillDrafts: [expect.objectContaining({ id: "draft-1" })],
			}),
		);
		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantMessageId: "assistant-message",
				assistantResponse: "",
			}),
		);
	});

	// Slice F — the offer the model made this turn. The assistant message does
	// not exist while the tool runs, so the offer rides the turn's tool-call
	// records and becomes message metadata here, where every turn kind
	// persists its assistant message.
	describe("instruction suggestions", () => {
		const suggestion = {
			id: "suggestion-1",
			status: "pending" as const,
			text: "Only suggest trains.",
			scope: { kind: "personal" as const },
			createdAt: 1_700_000_000_000,
		};

		it("writes this turn's offer onto the assistant message", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: {},
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: { model: "model-1", modelDisplayName: "Model One" },
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
				toolCalls: [
					{ name: "research_web", input: {}, status: "done" },
					{
						name: "suggest_instruction",
						input: { text: "Only suggest trains." },
						status: "done",
						instructionSuggestion: suggestion,
					},
				],
			});

			expect(mockCreateMessage).toHaveBeenCalledWith(
				"conv-1",
				"assistant",
				"assistant response",
				undefined,
				undefined,
				expect.objectContaining({
					instructionSuggestions: [suggestion],
				}),
			);
		});

		it("omits the field entirely when the turn offered nothing", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: {},
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: { model: "model-1", modelDisplayName: "Model One" },
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
				toolCalls: [
					{
						name: "suggest_instruction",
						input: { text: "Only suggest trains." },
						status: "done",
						// A refusal, not an offer.
						instructionSuggestion: null,
					},
				],
			});

			// `[]` would be a record that says "this turn offered something,
			// and it was nothing" — absence is the honest shape.
			const metadata = mockCreateMessage.mock.calls.at(-1)?.[5] as Record<
				string,
				unknown
			>;
			expect(metadata).not.toHaveProperty("instructionSuggestions");
		});

		it("drops the offer when the same turn drafts a skill", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: {
					skillDrafts: [{ id: "draft-1" } as never],
				},
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: { model: "model-1", modelDisplayName: "Model One" },
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
				toolCalls: [
					{
						name: "suggest_instruction",
						input: { text: "Only suggest trains." },
						status: "done",
						instructionSuggestion: suggestion,
					},
				],
			});

			// One turn asks once: the Skill Draft Card is the thing to review, so
			// the standing-instruction row must not stand beside it (or in its
			// place, when the card is the only one the person is expecting).
			const metadata = mockCreateMessage.mock.calls.at(-1)?.[5] as Record<
				string,
				unknown
			>;
			expect(metadata).not.toHaveProperty("instructionSuggestions");
			expect(metadata).toHaveProperty("skillDrafts", [
				expect.objectContaining({ id: "draft-1" }),
			]);
		});
	});

	it("creates the assistant message before attachment persistence in stream mode", async () => {
		const callOrder: string[] = [];
		mockCreateMessage.mockImplementation(
			async (
				_conversationId: string,
				role: "user" | "assistant",
			): Promise<ChatMessage> => {
				callOrder.push(`${role}:create`);
				return makeChatMessage(
					`${role}-message`,
					role,
					role === "user"
						? "normalized user message"
						: "visible assistant response",
				);
			},
		);
		mockPersistUserTurnAttachments.mockImplementation(async () => {
			callOrder.push("attachments:persist");
			return [];
		});
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "stream",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "normalized user message",
			persistUserMessage: true,
			normalizedMessage: "normalized user message",
			upstreamMessage: "upstream prompt payload",
			assistantResponse: "visible assistant response",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: ["att-1"],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 5,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_stream",
		});

		expect(callOrder).toEqual([
			"user:create",
			"assistant:create",
			"attachments:persist",
		]);
	});

	it("adds baseline Depth Metadata when persisting a completed assistant message", async () => {
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "normalized user message",
			persistUserMessage: true,
			normalizedMessage: "normalized user message",
			upstreamMessage: "upstream prompt payload",
			assistantResponse: "visible assistant response",
			assistantMetadata: {
				evidenceStatus: "pending",
				modelDisplayName: "Model One",
			},
			reasoningDepth: "thorough",
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "provider:local:model-a",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 5,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"visible assistant response",
			undefined,
			undefined,
			expect.objectContaining({
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "standard",
					fallback: false,
					modelId: "provider:local:model-a",
					modelDisplayName: "Model One",
				},
			}),
		);
	});

	it("persists resolved Auto Depth Metadata from preflight instead of rebuilding the baseline", async () => {
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "normalized user message",
			persistUserMessage: true,
			normalizedMessage: "normalized user message",
			upstreamMessage: "upstream prompt payload",
			assistantResponse: "visible assistant response",
			assistantMetadata: {
				evidenceStatus: "pending",
				modelDisplayName: "Provider Model A",
				providerDisplayName: "Provider One",
			},
			reasoningDepth: "thorough",
			depthMetadata: {
				requested: "thorough",
				appliedProfile: "extended",
				fallback: false,
				classifierSource: "control_model",
				modelId: "model1",
				modelDisplayName: "Model One",
			},
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "provider:local:model-a",
				modelDisplayName: "Provider Model A",
				promptTokens: 8,
				completionTokens: 5,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
		});

		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"visible assistant response",
			undefined,
			undefined,
			expect.objectContaining({
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "extended",
					fallback: false,
					classifierSource: "control_model",
					modelId: "provider:local:model-a",
					modelDisplayName: "Provider Model A",
					providerDisplayName: "Provider One",
				},
			}),
		);
	});

	it("swallows attachment persistence failures in stream mode instead of failing the turn", async () => {
		mockPersistUserTurnAttachments.mockImplementation(async () => {
			throw new Error("attachment offline");
		});
		const { finalizeChatTurn } = await import("./finalize");

		// finalize no longer hands back a pending attachmentTask for the caller
		// to await — attachment persistence is scheduled and swallowed entirely
		// inside finalize's own background projection. The turn as a whole must
		// still resolve cleanly despite the attachment failure.
		await expect(
			finalizeChatTurn({
				turnKind: "stream",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "normalized user message",
				persistUserMessage: true,
				normalizedMessage: "normalized user message",
				upstreamMessage: "upstream prompt payload",
				assistantResponse: "visible assistant response",
				assistantMetadata: { evidenceStatus: "pending" },
				attachmentIds: ["att-1"],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: {
					model: "model-1",
					modelDisplayName: "Model One",
					promptTokens: 8,
					completionTokens: 5,
					generationTimeMs: undefined,
					providerUsage: null,
				},
				assistantMirrorContent: "assistant mirror text",
				maintenanceReason: "chat_stream",
			}),
		).resolves.toEqual(
			expect.objectContaining({
				assistantMessage: expect.objectContaining({ id: "assistant-message" }),
			}),
		);
		await flushMicrotasks();

		expect(mockPersistUserTurnAttachments).toHaveBeenCalled();
	});

	it("returns the durable completion result while the follow-up work runs in the background", async () => {
		const evidenceDeferred = (() => {
			let resolve!: () => void;
			const promise = new Promise<void>((res) => {
				resolve = res;
			});
			return { promise, resolve };
		})();
		const mockBuildAssistantEvidenceSummary =
			buildAssistantEvidenceSummary as ReturnType<typeof vi.fn>;
		mockBuildAssistantEvidenceSummary.mockImplementationOnce(
			async () => evidenceDeferred.promise,
		);
		const { finalizeChatTurn } = await import("./finalize");

		const postTurnDeferred = (() => {
			let resolve!: () => void;
			const promise = new Promise<void>((res) => {
				resolve = res;
			});
			return { promise, resolve };
		})();
		mockPersistAssistantEvidence.mockImplementationOnce(
			async () => evidenceDeferred.promise,
		);
		mockRunPostTurnTasks.mockImplementationOnce(
			async () => postTurnDeferred.promise,
		);
		const completion = await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "normalized user message",
			persistUserMessage: true,
			normalizedMessage: "normalized user message",
			upstreamMessage: "upstream prompt payload",
			assistantResponse: "visible assistant response",
			assistantMetadata: {
				evidenceStatus: "pending",
				modelDisplayName: "Model One",
			},
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 5,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
		});

		expect(completion.userMessage).toEqual(
			expect.objectContaining({ id: "user-message" }),
		);
		expect(completion.assistantMessage).toEqual(
			expect.objectContaining({ id: "assistant-message" }),
		);
		expect(mockRunUserMemoryMaintenance).not.toHaveBeenCalled();

		// A send turn's tail (memory judge / summary / maintenance) is started by
		// finalize itself, in the background, right after the eager projection
		// resolves — the caller gets the durable receipt above and nothing to
		// separately schedule. waitForEvidenceBeforePostTurnTasks now derives to
		// false for every send turn, so runPostTurnTasks fires without waiting
		// for the still-pending evidence write.
		expect(mockPersistAssistantEvidence).toHaveBeenCalledTimes(1);
		expect(mockRunPostTurnTasks).toHaveBeenCalledTimes(1);
		evidenceDeferred.resolve();
		postTurnDeferred.resolve();
		await flushMicrotasks();
	});

	// Fix 1 (data-loss race) — finalize must hand the tail the SAME in-flight
	// evidence-write promise it created, so the rail-summary step can await the
	// real evidence write (not a copy) before its own metadataJson RMW. This is
	// the send-path wiring that keeps the rail write from clobbering evidence on
	// the concurrent path.
	it("threads the in-flight evidence write to runPostTurnTasks as the rail-summary barrier", async () => {
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "normalized user message",
			persistUserMessage: true,
			normalizedMessage: "normalized user message",
			upstreamMessage: "upstream prompt payload",
			assistantResponse: "visible assistant response",
			assistantMetadata: { evidenceStatus: "pending" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 5,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
		});

		expect(mockRunPostTurnTasks).toHaveBeenCalledTimes(1);
		const [runArgs] = mockRunPostTurnTasks.mock.calls[0] as [
			{ evidenceWriteBarrier?: Promise<unknown> },
		];
		// The barrier is exactly the evidence task finalize created from
		// persistAssistantEvidence — same promise handle, not a re-wrap.
		expect(runArgs.evidenceWriteBarrier).toBe(
			mockPersistAssistantEvidence.mock.results[0]?.value,
		);
	});

	it("forwards Atlas-style skip options through finalization without disabling other completion work", async () => {
		mockPersistAssistantTurnState.mockResolvedValue({
			activeWorkingSet: [],
			taskState: null,
			contextDebug: null,
			workCapsule: {
				taskSummary: "Atlas task",
				workflowSummary: "Atlas workflow",
				artifact: { name: "Atlas report" },
			},
		});
		const { finalizeChatTurn } = await import("./finalize");

		await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "atlas request",
			persistUserMessage: true,
			normalizedMessage: "atlas request",
			upstreamMessage: "atlas request",
			assistantResponse: "atlas queued",
			assistantMetadata: { evidenceStatus: "not_applicable" },
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: null,
			assistantMirrorContent: "atlas queued",
			maintenanceReason: "chat_send",
			skipAssistantProseMemoryIntake: true,
		});
		// finalize starts the tail (which threads skipAssistantProseMemoryIntake
		// through to runPostTurnTasks) itself; nothing is returned for the
		// caller to trigger.
		await flushMicrotasks();

		expect(mockPersistAssistantTurnState).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantResponse: "atlas queued",
			}),
		);
		expect(mockRunPostTurnTasks).toHaveBeenCalledWith(
			expect.objectContaining({
				assistantResponse: "atlas queued",
				skipAssistantProseMemoryIntake: true,
			}),
		);
	});

	it("skips assistant-prose memory intake while preserving summary refresh and maintenance", async () => {
		const { runPostTurnTasks } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await runPostTurnTasks({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			upstreamMessage: "atlas request",
			userMessage: "atlas request",
			userMessageId: "user-message",
			assistantResponse: "atlas queued",
			assistantMirrorContent: "atlas queued",
			assistantMessageId: "assistant-message",
			workCapsule: {
				taskSummary: "Atlas task",
				workflowSummary: "Atlas workflow",
				artifact: { name: "Atlas report" },
			},
			maintenanceReason: "chat_send",
			startedResetGeneration: 0,
			skipAssistantProseMemoryIntake: true,
		});

		expect(mockJudgeFinishedTurn).not.toHaveBeenCalled();
		expect(mockRefreshConversationSummary).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			userMessage: "atlas request",
			assistantResponse: "atlas queued",
			startedResetGeneration: 0,
		});
		expect(mockRunUserMemoryMaintenance).toHaveBeenCalledWith(
			"user-1",
			"chat_send",
		);
	});

	it("returns no context-source projection from the completion boundary", async () => {
		const mockGetProjectReferenceContext =
			getProjectReferenceContext as ReturnType<typeof vi.fn>;
		mockPersistAssistantTurnState.mockResolvedValue({
			activeWorkingSet: [
				{
					id: "working-1",
					type: "generated_output",
					name: "Working output",
					mimeType: null,
					sizeBytes: null,
					conversationId: "conv-1",
					summary: null,
					createdAt: 0,
					updatedAt: 0,
				},
			],
			taskState: null,
			contextDebug: null,
			workCapsule: {} as unknown as undefined,
		});
		const { finalizeChatTurn } = await import("./finalize");

		const completion = await finalizeChatTurn({
			turnKind: "send",
			responseLanguage: "en",
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "normalized user message",
			persistUserMessage: true,
			normalizedMessage: "normalized user message",
			upstreamMessage: "upstream prompt payload",
			assistantResponse: "visible assistant response",
			assistantMetadata: {
				evidenceStatus: "pending",
				modelDisplayName: "Model One",
			},
			attachmentIds: [],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "model-1",
				modelDisplayName: "Model One",
				promptTokens: 8,
				completionTokens: 5,
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: "assistant mirror text",
			maintenanceReason: "chat_send",
		});

		// The send path used to assemble a Context Sources projection here and
		// put it in the response body; both halves are gone.
		expect(completion).not.toHaveProperty("contextSources");
		expect(mockGetProjectReferenceContext).not.toHaveBeenCalled();
		// The turn-state projection the completion still carries is untouched.
		expect(completion.turnState?.activeWorkingSet).toEqual([
			expect.objectContaining({ id: "working-1" }),
		]);
	});

	it("records document refinement correction from Working Document Selection", async () => {
		const mockGetArtifactsForUser = getArtifactsForUser as ReturnType<
			typeof vi.fn
		>;
		const mockRecordMemoryEvent = recordMemoryBehaviorEvent as ReturnType<
			typeof vi.fn
		>;
		const mockResolveSelection = resolveWorkingDocumentSelection as ReturnType<
			typeof vi.fn
		>;
		mockGetArtifactsForUser.mockResolvedValueOnce([
			{
				id: "brief-v1",
				userId: "user-1",
				type: "generated_output",
				retrievalClass: "durable",
				name: "brief-v1.pdf",
				mimeType: "application/pdf",
				sizeBytes: 100,
				conversationId: "conv-1",
				summary: null,
				createdAt: 1,
				updatedAt: 1,
				extension: "pdf",
				storagePath: null,
				contentText: null,
				metadata: {
					documentFamilyId: "family-brief",
					documentLabel: "Project brief",
				},
			},
		]);
		mockResolveSelection.mockReturnValueOnce({
			documentFocused: true,
			currentDocument: {
				artifactId: "brief-v1",
				familyId: "family-brief",
				reasonCodes: ["recent_user_correction"],
				source: "active_focus",
			},
			latestGeneratedDocumentIds: [],
			activeFocus: { artifactIds: ["brief-v1"] },
			correction: { hasSignal: true, targetArtifactIds: ["brief-v1"] },
			recentRefinement: { familyId: null, artifactIds: [] },
			reset: { hasSignal: false, suppressCarryover: false },
			currentTurnReasonCodesByArtifactId: new Map([
				["brief-v1", ["recent_user_correction"]],
			]),
			prompt: {
				reasonCodesByArtifactId: new Map([
					["brief-v1", ["recent_user_correction"]],
				]),
			},
			workingSet: {
				candidateArtifactIds: ["brief-v1"],
				candidateSignalsByArtifactId: new Map(),
			},
			retrieval: {
				preferredArtifactId: "brief-v1",
				preferredGeneratedFamilyId: null,
				suppressGeneratedCarryover: false,
				hasExplicitResetSignal: false,
			},
			taskEvidence: {
				protectedArtifactIds: ["brief-v1"],
				workingDocumentProtectedArtifactIds: ["brief-v1"],
			},
		});
		const { persistAssistantTurnState } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await persistAssistantTurnState({
			userId: "user-1",
			conversationId: "conv-1",
			normalizedMessage: "Please use the alternate tone.",
			assistantResponse: "Updated brief.",
			attachmentIds: [],
			activeDocumentArtifactId: "brief-v1",
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			userMessageId: "user-message-1",
			assistantMessageId: "assistant-message-1",
			analytics: null,
		});

		expect(mockRecordMemoryEvent).toHaveBeenCalledWith(
			expect.objectContaining({
				eventType: "document_refined",
				payload: expect.objectContaining({
					explicitCorrection: true,
				}),
			}),
		);
	});

	// A landed turn clears the conversation's saved draft only when that draft is
	// the text the turn sent. The browser deletes the draft itself when the
	// composer sends; this is the backstop for a draft save that lands just after
	// that delete. Anything else saved is words typed while the reply was coming.
	describe("the draft a landed turn clears", () => {
		const landedTurn = {
			userId: "user-1",
			conversationId: "conv-1",
			normalizedMessage: "A question.",
			assistantResponse: "An answer.",
			attachmentIds: [],
			activeDocumentArtifactId: undefined,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			userMessageId: "user-message-1",
			assistantMessageId: "assistant-message-1",
			analytics: null,
		};

		function savedDraft(draftText: string): ConversationDraft {
			return {
				conversationId: "conv-1",
				draftText,
				selectedAttachmentIds: [],
				selectedAttachments: [],
				selectedLinkedSources: [],
				pendingSkill: null,
				updatedAt: 1,
			};
		}

		/** The turn lands while `saved` is what the server holds as the draft. */
		async function land(
			saved: ConversationDraft | null | Error,
			options: { sent?: string; clearFails?: boolean } = {},
		) {
			const drafts = await import("$lib/server/services/conversation-drafts");
			vi.mocked(drafts.getConversationDraft).mockReset();
			if (saved instanceof Error) {
				vi.mocked(drafts.getConversationDraft).mockRejectedValue(saved);
			} else {
				vi.mocked(drafts.getConversationDraft).mockResolvedValue(saved);
			}
			vi.mocked(drafts.clearConversationDraft).mockReset();
			if (options.clearFails) {
				vi.mocked(drafts.clearConversationDraft).mockRejectedValue(
					new Error("database is locked"),
				);
			} else {
				vi.mocked(drafts.clearConversationDraft).mockResolvedValue(undefined);
			}
			const { persistAssistantTurnState } =
				await vi.importActual<typeof import("./finalize-steps")>(
					"./finalize-steps",
				);
			// A rejection here is the turn failing, which is what these must not do.
			const result = await persistAssistantTurnState({
				...landedTurn,
				normalizedMessage: options.sent ?? landedTurn.normalizedMessage,
			});
			return { ...drafts, result };
		}

		it("clears the saved draft when it is the text the turn sent, whitespace aside", async () => {
			const { clearConversationDraft, getConversationDraft } = await land(
				savedDraft("  A question.\n"),
			);

			expect(getConversationDraft).toHaveBeenCalledWith("user-1", "conv-1");
			expect(clearConversationDraft).toHaveBeenCalledWith("user-1", "conv-1");
		});

		it("keeps a saved draft that is not the text the turn sent", async () => {
			const { clearConversationDraft, getConversationDraft } = await land(
				savedDraft("typed while the reply was coming"),
			);

			expect(clearConversationDraft).not.toHaveBeenCalled();
			expect(getConversationDraft).toHaveBeenCalledWith("user-1", "conv-1");
		});

		it("never takes an empty message for the text of a draft that holds only files", async () => {
			const { clearConversationDraft } = await land(savedDraft(""), {
				sent: "  ",
			});

			expect(clearConversationDraft).not.toHaveBeenCalled();
		});

		it("has nothing to clear when no draft is saved", async () => {
			const { clearConversationDraft, getConversationDraft } = await land(null);

			expect(clearConversationDraft).not.toHaveBeenCalled();
			expect(getConversationDraft).toHaveBeenCalledWith("user-1", "conv-1");
		});

		it("lands the turn all the same when the draft cannot be read", async () => {
			const { clearConversationDraft, getConversationDraft, result } =
				await land(new Error("database is locked"));

			expect(clearConversationDraft).not.toHaveBeenCalled();
			expect(getConversationDraft).toHaveBeenCalledWith("user-1", "conv-1");
			expect(result).toBeDefined();
		});

		it("lands the turn all the same when the draft cannot be cleared", async () => {
			const { clearConversationDraft, result } = await land(
				savedDraft("A question."),
				{ clearFails: true },
			);

			expect(clearConversationDraft).toHaveBeenCalledWith("user-1", "conv-1");
			expect(result).toBeDefined();
		});
	});

	it("does not record document refinement when Working Document Selection ignores a stale active document", async () => {
		const mockGetArtifactsForUser = getArtifactsForUser as ReturnType<
			typeof vi.fn
		>;
		const mockRecordMemoryEvent = recordMemoryBehaviorEvent as ReturnType<
			typeof vi.fn
		>;
		mockGetArtifactsForUser.mockResolvedValueOnce([
			{
				id: "brief-v1",
				userId: "user-1",
				type: "generated_output",
				retrievalClass: "durable",
				name: "brief-v1.pdf",
				mimeType: "application/pdf",
				sizeBytes: 100,
				conversationId: "conv-1",
				summary: null,
				createdAt: 1,
				updatedAt: 1,
				extension: "pdf",
				storagePath: null,
				contentText: null,
				metadata: {
					documentFamilyId: "family-brief",
					documentLabel: "Project brief",
				},
			},
		]);
		const { persistAssistantTurnState } =
			await vi.importActual<typeof import("./finalize-steps")>(
				"./finalize-steps",
			);

		await persistAssistantTurnState({
			userId: "user-1",
			conversationId: "conv-1",
			normalizedMessage: "What is the capital of France?",
			assistantResponse: "Paris.",
			attachmentIds: [],
			activeDocumentArtifactId: "brief-v1",
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			userMessageId: "user-message-1",
			assistantMessageId: "assistant-message-1",
			analytics: null,
		});

		expect(mockRecordMemoryEvent).not.toHaveBeenCalled();
	});

	// M1 — server stream-timeline marks (firstByteMs/firstThinkingMs/
	// firstTokenMs) persisted to messageAnalytics. See ADR-0042's amendment.
	describe("stream-timeline marks analytics (M1)", () => {
		beforeEach(() => {
			mockIsConversationIncognito.mockResolvedValue(false);
		});

		it("threads firstByteMs/firstThinkingMs/firstTokenMs through persistAssistantTurnState into recordMessageAnalytics", async () => {
			const mockRecordMessageAnalytics = recordMessageAnalytics as ReturnType<
				typeof vi.fn
			>;
			const { persistAssistantTurnState } =
				await vi.importActual<typeof import("./finalize-steps")>(
					"./finalize-steps",
				);

			await persistAssistantTurnState({
				userId: "user-1",
				conversationId: "conv-1",
				normalizedMessage: "What is the capital of France?",
				assistantResponse: "Paris.",
				attachmentIds: [],
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				userMessageId: "user-message-1",
				assistantMessageId: "assistant-message-1",
				analytics: {
					model: "model-1",
					firstByteMs: 42,
					firstThinkingMs: 44,
					firstTokenMs: 55,
				},
			});

			expect(mockRecordMessageAnalytics).toHaveBeenCalledWith(
				expect.objectContaining({
					messageId: "assistant-message-1",
					firstByteMs: 42,
					firstThinkingMs: 44,
					firstTokenMs: 55,
				}),
			);
		});

		it("records only the marks a turn reached via recordAssistantTurnAnalytics when turn-state persistence is skipped (e.g. a stopped stream), without invoking the full turn-state projection", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "stream",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "partial answer",
				assistantMetadata: { wasStopped: true },
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: {
					model: "model-1",
					firstByteMs: 40,
					firstThinkingMs: 61,
					// firstTokenMs never reached — stopped before any visible token.
				},
				assistantMirrorContent: "",
				maintenanceReason: "chat_stream",
				// Mirrors stream-completion.ts's `persistTurnState: !wasStopped`.
				persistTurnState: false,
			});

			expect(mockRecordAssistantTurnAnalytics).toHaveBeenCalledWith(
				expect.objectContaining({
					userId: "user-1",
					conversationId: "conv-1",
					assistantMessageId: "assistant-message",
					analytics: expect.objectContaining({
						firstByteMs: 40,
						firstThinkingMs: 61,
					}),
				}),
			);
			// The heavier turn-state projection (working set, task-state
			// checkpoint, document refinement, ...) is NOT resurrected just to
			// carry the timing marks — a stopped turn still skips it.
			expect(mockPersistAssistantTurnState).not.toHaveBeenCalled();
		});

		it("ADR-0042 invariant: a throwing analytics sink does not fail persistAssistantTurnState or the turn's other post-turn work", async () => {
			const mockRecordMessageAnalytics = recordMessageAnalytics as ReturnType<
				typeof vi.fn
			>;
			mockRecordMessageAnalytics.mockRejectedValueOnce(
				new Error("analytics sink unavailable"),
			);
			const errorSpy = vi
				.spyOn(console, "error")
				.mockImplementation(() => undefined);
			const { persistAssistantTurnState } =
				await vi.importActual<typeof import("./finalize-steps")>(
					"./finalize-steps",
				);

			// Malformed marks (NaN/negative) alongside a throwing sink — neither
			// should surface as a rejection here.
			await expect(
				persistAssistantTurnState({
					userId: "user-1",
					conversationId: "conv-1",
					normalizedMessage: "What is the capital of France?",
					assistantResponse: "Paris.",
					attachmentIds: [],
					contextStatus: null,
					initialTaskState: null,
					initialContextDebug: null,
					userMessageId: "user-message-1",
					assistantMessageId: "assistant-message-1",
					analytics: {
						model: "model-1",
						firstByteMs: Number.NaN,
						firstThinkingMs: -5,
						firstTokenMs: 55,
					},
				}),
			).resolves.toBeDefined();

			expect(mockRecordMessageAnalytics).toHaveBeenCalled();
			errorSpy.mockRestore();
		});
	});

	describe("incognito telemetry suppression", () => {
		beforeEach(() => {
			mockIsConversationIncognito.mockResolvedValue(false);
		});

		it("persistAssistantTurnState records usage/cost analytics for a normal (non-incognito) turn", async () => {
			mockIsConversationIncognito.mockResolvedValueOnce(false);
			const mockRecordMessageAnalytics = recordMessageAnalytics as ReturnType<
				typeof vi.fn
			>;
			const { persistAssistantTurnState } =
				await vi.importActual<typeof import("./finalize-steps")>(
					"./finalize-steps",
				);

			await persistAssistantTurnState({
				userId: "user-1",
				conversationId: "conv-1",
				normalizedMessage: "What is the capital of France?",
				assistantResponse: "Paris.",
				attachmentIds: [],
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				userMessageId: "user-message-1",
				assistantMessageId: "assistant-message-1",
				analytics: {
					model: "model-1",
					modelDisplayName: "Model One",
					promptTokens: 10,
					completionTokens: 5,
				},
			});

			expect(mockIsConversationIncognito).toHaveBeenCalledWith("conv-1");
			expect(mockRecordMessageAnalytics).toHaveBeenCalledWith(
				expect.objectContaining({
					messageId: "assistant-message-1",
					conversationId: "conv-1",
					userId: "user-1",
					model: "model-1",
				}),
			);
		});

		it("persistAssistantTurnState skips usage/cost analytics for an incognito turn", async () => {
			mockIsConversationIncognito.mockResolvedValueOnce(true);
			const mockRecordMessageAnalytics = recordMessageAnalytics as ReturnType<
				typeof vi.fn
			>;
			const { persistAssistantTurnState } =
				await vi.importActual<typeof import("./finalize-steps")>(
					"./finalize-steps",
				);

			await persistAssistantTurnState({
				userId: "user-1",
				conversationId: "conv-secret",
				normalizedMessage: "What is the capital of France?",
				assistantResponse: "Paris.",
				attachmentIds: [],
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				userMessageId: "user-message-1",
				assistantMessageId: "assistant-message-1",
				analytics: {
					model: "model-1",
					modelDisplayName: "Model One",
					promptTokens: 10,
					completionTokens: 5,
				},
			});

			expect(mockIsConversationIncognito).toHaveBeenCalledWith("conv-secret");
			expect(mockRecordMessageAnalytics).not.toHaveBeenCalled();
		});

		it("finalizeChatTurn still persists the assistant message and writes no usage row for an incognito turn", async () => {
			mockIsConversationIncognito.mockResolvedValue(true);
			const mockRecordMessageAnalytics = recordMessageAnalytics as ReturnType<
				typeof vi.fn
			>;
			const { finalizeChatTurn } = await import("./finalize");

			const completion = await finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-secret",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: {},
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: {
					model: "model-1",
					modelDisplayName: "Model One",
					promptTokens: 10,
					completionTokens: 5,
				},
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
			});

			// The conversation and its messages stay saved (incognito is
			// saved-but-untracked, not hidden).
			expect(mockCreateMessage).toHaveBeenCalledWith(
				"conv-secret",
				"assistant",
				"assistant response",
				undefined,
				undefined,
				expect.anything(),
			);
			expect(completion.assistantMessage?.id).toBe("assistant-message");
			// No usage/cost analytics row is written for this turn.
			expect(mockRecordMessageAnalytics).not.toHaveBeenCalled();
		});
	});

	// Analytics overhaul (backend half) — activity_events rows for this turn's
	// tool calls and applied skill.
	describe("activity_events recording", () => {
		it("records this turn's tool calls keyed to the assistant message and model", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: {},
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: { model: "model-1", modelDisplayName: "Model One" },
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
				toolCalls: [
					{ name: "research_web", input: {}, status: "done" },
					{ name: "fetch_url", input: {}, status: "failed" },
				],
			});

			expect(mockRecordToolCallActivityEvents).toHaveBeenCalledWith({
				userId: "user-1",
				conversationId: "conv-1",
				messageId: "assistant-message",
				modelId: "model-1",
				toolCalls: [
					{ name: "research_web", input: {}, status: "done" },
					{ name: "fetch_url", input: {}, status: "failed" },
				],
			});
		});

		it("records a skill_use activity event when a skill was applied this turn", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: {},
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: { model: "model-1" },
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
				skillUse: { displayName: "My Skill" },
			});

			expect(mockRecordSkillUseActivityEvent).toHaveBeenCalledWith({
				userId: "user-1",
				conversationId: "conv-1",
				messageId: "assistant-message",
				modelId: "model-1",
				displayName: "My Skill",
			});
		});

		it("does not record a skill_use event when no skill was applied", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "send",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "assistant response",
				assistantMetadata: {},
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: { model: "model-1" },
				assistantMirrorContent: "assistant response",
				maintenanceReason: "chat_send",
			});

			expect(mockRecordSkillUseActivityEvent).not.toHaveBeenCalled();
		});

		it("still records tool calls when turn-state persistence is skipped (e.g. a stopped stream)", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				turnKind: "stream",
				responseLanguage: "en",
				userId: "user-1",
				conversationId: "conv-1",
				userMessageContent: "user message",
				persistUserMessage: true,
				normalizedMessage: "user message",
				upstreamMessage: "upstream message",
				assistantResponse: "partial answer",
				assistantMetadata: { wasStopped: true },
				attachmentIds: [],
				activeDocumentArtifactId: null,
				contextStatus: null,
				initialTaskState: null,
				initialContextDebug: null,
				analytics: { model: "model-1" },
				assistantMirrorContent: "",
				maintenanceReason: "chat_stream",
				persistTurnState: false,
				toolCalls: [{ name: "research_web", input: {}, status: "done" }],
			});

			expect(mockRecordToolCallActivityEvents).toHaveBeenCalledWith(
				expect.objectContaining({
					messageId: "assistant-message",
					toolCalls: [{ name: "research_web", input: {}, status: "done" }],
				}),
			);
		});

		// Gap 2 — regenerate and edit-resend are the best proxy for "the answer
		// was wrong". The turn's own `turnOrigin` decides it: request.ts only
		// ever yields "send" / "edit_resend" from a client body, and
		// chat-turn/retry.ts stamps "regenerate" / "error_retry"
		// itself. Only a user-chosen regenerate and an edit-and-resend are
		// recorded. A Retry after a failed turn judges the failure.
		const turnOriginBaseParams = {
			userId: "user-1",
			conversationId: "conv-1",
			userMessageContent: "user message",
			normalizedMessage: "user message",
			upstreamMessage: "upstream message",
			assistantResponse: "assistant response",
			assistantMetadata: {},
			attachmentIds: [] as string[],
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: { model: "model-1" },
			assistantMirrorContent: "assistant response",
			maintenanceReason: "chat_stream",
		} as const;

		it("records a regenerate activity event, attributed to the turn's model, for a regenerate turn", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				...turnOriginBaseParams,
				turnKind: "stream",
				responseLanguage: "en",
				persistUserMessage: false,
				turnOrigin: "regenerate",
			});

			expect(mockRecordTurnOriginActivityEvent).toHaveBeenCalledWith({
				userId: "user-1",
				conversationId: "conv-1",
				messageId: "assistant-message",
				modelId: "model-1",
				kind: "regenerate",
			});
		});

		it("records an edit_resend activity event, attributed to the turn's model, for an edit-and-resend turn", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				...turnOriginBaseParams,
				turnKind: "stream",
				responseLanguage: "en",
				persistUserMessage: true,
				turnOrigin: "edit_resend",
			});

			expect(mockRecordTurnOriginActivityEvent).toHaveBeenCalledWith({
				userId: "user-1",
				conversationId: "conv-1",
				messageId: "assistant-message",
				modelId: "model-1",
				kind: "edit_resend",
			});
		});

		it("does not count an error Retry as a regenerate", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				...turnOriginBaseParams,
				turnKind: "stream",
				responseLanguage: "en",
				persistUserMessage: false,
				turnOrigin: "error_retry",
			});

			expect(mockRecordTurnOriginActivityEvent).not.toHaveBeenCalled();
		});

		it("does not infer a regenerate from persistUserMessage: false alone", async () => {
			// /api/chat/stream accepts skipPersistUserMessage straight from the
			// client body, so it is not a server-owned regenerate signal.
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				...turnOriginBaseParams,
				turnKind: "stream",
				responseLanguage: "en",
				persistUserMessage: false,
				turnOrigin: "send",
			});

			expect(mockRecordTurnOriginActivityEvent).not.toHaveBeenCalled();
		});

		it("does not record a regenerate or edit_resend event for an ordinary send", async () => {
			const { finalizeChatTurn } = await import("./finalize");

			await finalizeChatTurn({
				...turnOriginBaseParams,
				turnKind: "send",
				responseLanguage: "en",
				persistUserMessage: true,
				maintenanceReason: "chat_send",
			});

			expect(mockRecordTurnOriginActivityEvent).not.toHaveBeenCalled();
		});
	});
});
