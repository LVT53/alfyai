import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	baseResolvedSkillDefinition,
	baseSkillSummary,
	baseUserSkillDefinition,
	buildInvalidJsonEvent,
	buildReasoningDepthMetadata,
	linkedSourceFixture,
	makeEvent,
	missingPendingSkill,
	seedConversation,
	seedConversationTurn,
	skillControlEnvelope,
	skillDraftOperation,
} from "./send.test-helpers";

vi.mock("$lib/server/auth/hooks", () => ({
	requireAuth: vi.fn(),
}));

vi.mock("$lib/server/services/conversations", () => ({
	getConversation: vi.fn(),
	touchConversation: vi.fn(),
}));

vi.mock("$lib/server/services/chat-turn/plain-normal-chat-model-run", () => ({
	runPlainNormalChatSendModel: vi.fn(),
}));

vi.mock("$lib/server/services/atlas", () => ({
	cancelAtlasJob: vi.fn(async () => null),
	linkAtlasJobAssistantMessage: vi.fn(),
	submitAtlasJobIntake: vi.fn(),
}));

vi.mock("$lib/server/services/chat-turn/active-streams", () => ({
	checkStreamCapacity: vi.fn(() => ({ allowed: true })),
	wasActiveChatStreamStopRequested: vi.fn(() => false),
}));

vi.mock("$lib/server/services/chat-turn/depth-selection", () => ({
	resolveReasoningDepthSelection: vi.fn(async ({ request }) => ({
		metadata: buildReasoningDepthMetadata(request),
	})),
}));

vi.mock("$lib/server/services/file-production", () => ({
	assignFileProductionJobsToAssistantMessage: vi.fn(async () => undefined),
	listConversationFileProductionJobs: vi.fn(async () => []),
}));

// Issue 7.5 — snapshotConversationPendingWrites/finalizeChatTurn's pending
// write reconciliation (chat-turn/finalize.ts) load/write real rows via
// these two functions with no override param on the SEND path, mirroring
// the file-production mock immediately above. Previously unmocked here,
// which meant every send.test.ts run silently hit the real
// $lib/server/db default (./data/chat.db) for these calls.
vi.mock("$lib/server/services/connections/pending-writes", () => ({
	assignPendingWritesToAssistantMessage: vi.fn(async () => undefined),
	listPendingWritesForConversation: vi.fn(async () => []),
}));

vi.mock("$lib/server/services/chat-files", () => ({
	getChatFilesForAssistantMessage: vi.fn(async () => []),
	syncGeneratedFilesToMemory: vi.fn(async () => undefined),
}));

vi.mock("$lib/server/services/analytics", () => ({
	recordMessageAnalytics: vi.fn(async () => undefined),
}));

// The one small call that names the conversation's language after the reply
// (chat-turn/conversation-language.ts): faked here, the real one is a control
// model call; its answer is set per test.
const { mockReadConversationLanguage } = vi.hoisted(() => ({
	mockReadConversationLanguage: vi.fn(async () => null as "en" | "hu" | null),
}));
vi.mock("$lib/server/services/chat-turn/conversation-language", () => ({
	readConversationLanguage: mockReadConversationLanguage,
}));

vi.mock("$lib/server/services/conversation-summaries", () => ({
	refreshConversationSummary: vi.fn(async () => undefined),
}));

vi.mock("$lib/server/services/memory-maintenance", () => ({
	runUserMemoryMaintenance: vi.fn(async () => undefined),
}));

vi.mock("$lib/server/services/messages", () => ({
	createMessage: vi.fn(),
	listMessages: vi.fn(async () => []),
	getLastMessage: vi.fn(async () => null),
	getLastConversationLanguage: vi.fn(async () => null),
	getPreviousUserMessageText: vi.fn(async () => null),
	updateMessageEvidence: vi.fn(async () => undefined),
	updateMessageWebCitationAudit: vi.fn(async () => undefined),
}));

vi.mock("$lib/server/services/knowledge", () => ({
	assertPromptReadyAttachments: vi.fn(async () => ({
		displayArtifacts: [],
		promptArtifacts: [],
	})),
	attachArtifactsToMessage: vi.fn(),
	createArtifactLink: vi.fn(async () => null),
	createGeneratedOutputArtifact: vi.fn(),
	getConversationWorkingSet: vi.fn(async () => []),
	getArtifactsForUser: vi.fn(async () => []),
	isAttachmentReadinessError: vi.fn((error: unknown) => {
		return (
			typeof error === "object" &&
			error !== null &&
			"code" in error &&
			(error as { code?: unknown }).code === "attachment_not_ready"
		);
	}),
	listConversationSourceArtifactIds: vi.fn(async () => []),
	recordConversationPromptUsage: vi.fn(async () => null),
	refreshConversationWorkingSet: vi.fn(async () => []),
	// The evidence step asks the knowledge boundary which project, if any, the
	// conversation belongs to. `null` — no project — is these tests' world: the
	// question is only asked because a conversation *can* be in one, and a
	// missing double would reject the call and mark the evidence "failed".
	resolveConversationProjectFiles: vi.fn(async () => null),
	upsertWorkCapsule: vi.fn(async () => null),
}));

vi.mock("$lib/server/services/linked-context-sources", () => ({
	addConversationLinkedContextSources: vi.fn(async () => []),
	isLinkedContextSourceError: vi.fn(() => false),
}));

vi.mock("$lib/server/services/skills/user-skills", () => ({
	getAvailableSkillDefinition: vi.fn(async () => baseUserSkillDefinition),
	getAvailableSkillSummary: vi.fn(async () => baseSkillSummary),
	resolveEffectiveSkillDefinition: vi.fn(
		async () => baseResolvedSkillDefinition,
	),
}));

vi.mock("$lib/server/services/task-state", () => ({
	attachContinuityToTaskState: vi.fn(
		async (_userId: string, taskState: unknown) => taskState,
	),
	getContextDebugState: vi.fn(async () => null),
	getConversationTaskState: vi.fn(async () => null),
	getProjectReferenceContext: vi.fn(async () => null),
	updateTaskStateCheckpoint: vi.fn(async () => null),
}));

vi.mock("$lib/server/services/memory-profile/reset-generation", () => ({
	getCurrentMemoryResetGeneration: vi.fn(async () => 0),
	isCurrentMemoryResetGeneration: vi.fn(async () => true),
	// The real no-op: with no expected generation it just reads the current one.
	assertExpectedMemoryResetGeneration: vi.fn(async () => 0),
}));

vi.mock("$lib/server/env", async (importOriginal) => ({
	gmailPilotEnabled: () => false,
	drivePilotEnabled: () => false,
	// Keep the real resolver so the db singleton opens the migrated throwaway
	// database provisioned by the vitest global setup, not a hard-coded ./data
	// path (gitignored local state, absent on a fresh clone).
	getDatabasePath: (await importOriginal<typeof import("$lib/server/env")>())
		.getDatabasePath,
	config: {
		maxMessageLength: 10000,
		model1MaxMessageLength: 10000,
		model2MaxMessageLength: 10000,
	},
}));

const configMockState = vi.hoisted(() => ({
	composerCommandRegistryEnabled: true,
	requestTimeoutMs: 300000,
}));

vi.mock("$lib/server/config-store", () => ({
	getConfig: vi.fn(() => ({
		requestTimeoutMs: configMockState.requestTimeoutMs,
		concurrentStreamLimit: 100,
		perUserStreamLimit: 10,
		composerCommandRegistryEnabled:
			configMockState.composerCommandRegistryEnabled,
		atlasWorkerEnabled: true,
		parallelApiKey: "parallel-key",
		model1: {
			displayName: "Model 1",
		},
		model2: {
			displayName: "Model 2",
		},
	})),
	getProviderById: vi.fn(async () => null),
	normalizeModelSelection: vi.fn((model: string) => model),
	getMaxMessageLength: vi.fn(() => 10000),
}));

import { requireAuth } from "$lib/server/auth/hooks";
import { getConfig } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import { atlasJobs, conversations, users } from "$lib/server/db/schema";
import {
	linkAtlasJobAssistantMessage,
	submitAtlasJobIntake,
} from "$lib/server/services/atlas";
import {
	getChatFilesForAssistantMessage,
	syncGeneratedFilesToMemory,
} from "$lib/server/services/chat-files";
import { checkStreamCapacity } from "$lib/server/services/chat-turn/active-streams";
import {
	removeSeededAskUser,
	seedWaitingAskQuestion,
} from "$lib/server/services/chat-turn/ask-questions.test-helpers";
import { resolveReasoningDepthSelection } from "$lib/server/services/chat-turn/depth-selection";
import { runPlainNormalChatSendModel } from "$lib/server/services/chat-turn/plain-normal-chat-model-run";
import {
	assignPendingWritesToAssistantMessage,
	listPendingWritesForConversation,
} from "$lib/server/services/connections/pending-writes";
import {
	getConversation,
	touchConversation,
} from "$lib/server/services/conversations";
import {
	captureServerLog,
	MARKED_TEXT,
	refusalRepeatingInput,
} from "$lib/server/services/error-cause.test-helpers";
import {
	assignFileProductionJobsToAssistantMessage,
	listConversationFileProductionJobs,
} from "$lib/server/services/file-production";
import { assertPromptReadyAttachments } from "$lib/server/services/knowledge";
import { addConversationLinkedContextSources } from "$lib/server/services/linked-context-sources";
import {
	createMessage,
	updateMessageEvidence,
	updateMessageWebCitationAudit,
} from "$lib/server/services/messages";
import {
	getAvailableSkillDefinition,
	getAvailableSkillSummary,
	resolveEffectiveSkillDefinition,
} from "$lib/server/services/skills/user-skills";
import { getProjectReferenceContext } from "$lib/server/services/task-state";
import { TURN_FINALIZATION_WINDOW_MS } from "$lib/shared/normal-chat-completion";
import { POST } from "./+server";

const mockRequireAuth = requireAuth as ReturnType<typeof vi.fn>;
const mockLinkAtlasJobAssistantMessage =
	linkAtlasJobAssistantMessage as ReturnType<typeof vi.fn>;
const mockSubmitAtlasJobIntake = submitAtlasJobIntake as ReturnType<
	typeof vi.fn
>;
const mockCheckStreamCapacity = checkStreamCapacity as ReturnType<typeof vi.fn>;
const mockGetConversation = getConversation as ReturnType<typeof vi.fn>;
const mockTouchConversation = touchConversation as ReturnType<typeof vi.fn>;
const mockRunPlainNormalChatSendModel =
	runPlainNormalChatSendModel as ReturnType<typeof vi.fn>;
const mockResolveReasoningDepthSelection =
	resolveReasoningDepthSelection as ReturnType<typeof vi.fn>;
const mockListFileProductionJobs =
	listConversationFileProductionJobs as ReturnType<typeof vi.fn>;
const mockAssignFileProductionJobs =
	assignFileProductionJobsToAssistantMessage as ReturnType<typeof vi.fn>;
const mockListPendingWrites = listPendingWritesForConversation as ReturnType<
	typeof vi.fn
>;
const mockAssignPendingWrites =
	assignPendingWritesToAssistantMessage as ReturnType<typeof vi.fn>;
const mockGetChatFilesForAssistantMessage =
	getChatFilesForAssistantMessage as ReturnType<typeof vi.fn>;
const mockSyncGeneratedFilesToMemory = syncGeneratedFilesToMemory as ReturnType<
	typeof vi.fn
>;
const mockCreateMessage = createMessage as ReturnType<typeof vi.fn>;
const mockUpdateMessageEvidence = updateMessageEvidence as ReturnType<
	typeof vi.fn
>;
const mockUpdateMessageWebCitationAudit =
	updateMessageWebCitationAudit as ReturnType<typeof vi.fn>;
const mockAssertPromptReadyAttachments =
	assertPromptReadyAttachments as ReturnType<typeof vi.fn>;
const mockAddConversationLinkedContextSources =
	addConversationLinkedContextSources as ReturnType<typeof vi.fn>;
const mockGetProjectReferenceContext = getProjectReferenceContext as ReturnType<
	typeof vi.fn
>;
const mockGetAvailableSkillSummary = getAvailableSkillSummary as ReturnType<
	typeof vi.fn
>;
const mockGetAvailableSkillDefinition =
	getAvailableSkillDefinition as ReturnType<typeof vi.fn>;
const mockResolveEffectiveSkillDefinition =
	resolveEffectiveSkillDefinition as ReturnType<typeof vi.fn>;

describe("POST /api/chat/send", () => {
	it("passes the board selection to the normal chat turn", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "make it smaller" },
			assistantMessage: { content: "Hello from AI!" },
		});
		const selection = { artifactId: "board-1", blockIds: ["photo-1"] };
		const response = await POST(
			makeEvent({
				message: "make it smaller",
				conversationId: "conv-1",
				selection,
			}),
		);
		expect(response.status).toBe(200);
		expect(mockRunPlainNormalChatSendModel).toHaveBeenCalledWith(
			expect.objectContaining({ selection }),
		);
	});

	beforeEach(() => {
		vi.clearAllMocks();
		mockCreateMessage.mockReset();
		mockReadConversationLanguage.mockReset();
		mockReadConversationLanguage.mockResolvedValue(null);
		configMockState.composerCommandRegistryEnabled = true;
		configMockState.requestTimeoutMs = 300000;
		mockRequireAuth.mockReturnValue(undefined);
		mockCheckStreamCapacity.mockReset();
		mockCheckStreamCapacity.mockReturnValue({ allowed: true });
		mockLinkAtlasJobAssistantMessage.mockRejectedValue(
			new Error("Unexpected Atlas link call"),
		);
		mockSubmitAtlasJobIntake.mockRejectedValue(
			new Error("Unexpected Atlas intake call"),
		);
		mockTouchConversation.mockImplementation(async () => null);
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Hello from AI!",
			contextStatus: undefined,
			modelId: "model1",
			modelDisplayName: "Model 1",
			providerUsage: null,
		});
		mockResolveReasoningDepthSelection.mockImplementation(
			async ({ request }) => ({
				metadata: buildReasoningDepthMetadata(request),
			}),
		);
		mockGetProjectReferenceContext.mockResolvedValue(null);
		mockCreateMessage.mockImplementation(async () => ({
			id: crypto.randomUUID(),
			role: "user",
			content: "",
			timestamp: Date.now(),
		}));
		mockAssertPromptReadyAttachments.mockResolvedValue({
			displayArtifacts: [],
			promptArtifacts: [],
		});
		mockListFileProductionJobs.mockResolvedValue([]);
		mockAssignFileProductionJobs.mockResolvedValue(undefined);
		mockListPendingWrites.mockResolvedValue([]);
		mockAssignPendingWrites.mockResolvedValue(undefined);
		mockGetChatFilesForAssistantMessage.mockResolvedValue([]);
		mockSyncGeneratedFilesToMemory.mockResolvedValue(undefined);
		mockGetAvailableSkillSummary.mockResolvedValue(baseSkillSummary);
		mockResolveEffectiveSkillDefinition.mockResolvedValue(
			baseResolvedSkillDefinition,
		);
		mockGetAvailableSkillDefinition.mockResolvedValue(baseUserSkillDefinition);
	});

	afterEach(() => vi.useRealTimers());
	it.each(["preflight", "preparation"])(
		"bounds hanging %s before model dispatch",
		async (stage) => {
			vi.useFakeTimers();
			configMockState.requestTimeoutMs = 1000;
			seedConversationTurn(mockGetConversation, mockCreateMessage);
			let release!: () => void;
			const held = new Promise<void>((r) => {
				release = r;
			});
			if (stage === "preflight")
				mockGetConversation.mockImplementationOnce(async () => {
					await held;
					return null;
				});
			else
				mockListPendingWrites.mockImplementationOnce(async () => {
					await held;
					return [];
				});
			const response = POST(
				makeEvent({ message: "Hello", conversationId: "conv-1" }),
			);
			await vi.advanceTimersByTimeAsync(1000 + TURN_FINALIZATION_WINDOW_MS);
			expect((await response).status).toBe(502);
			release();
			await vi.advanceTimersByTimeAsync(0);
			expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
		},
	);
	it("fences assistant persistence after a late user write", async () => {
		vi.useFakeTimers();
		configMockState.requestTimeoutMs = 1000;
		seedConversationTurn(mockGetConversation, mockCreateMessage);
		let release!: () => void;
		const held = new Promise<void>((r) => {
			release = r;
		});
		mockCreateMessage.mockReset();
		mockCreateMessage.mockImplementationOnce(async () => {
			await held;
			return {
				id: "user-saved",
				role: "user",
				content: "Hello",
				timestamp: Date.now(),
			};
		});
		const response = POST(
			makeEvent({ message: "Hello", conversationId: "conv-1" }),
		);
		await vi.advanceTimersByTimeAsync(1000 + TURN_FINALIZATION_WINDOW_MS);
		expect((await response).status).toBe(502);
		release();
		await vi.advanceTimersByTimeAsync(0);
		expect(mockCreateMessage).toHaveBeenCalledTimes(1);
	});
	it("returns scoped pending while the assistant commit settles", async () => {
		vi.useFakeTimers();
		configMockState.requestTimeoutMs = 1000;
		seedConversationTurn(mockGetConversation, mockCreateMessage);
		let release!: () => void;
		const held = new Promise<void>((r) => {
			release = r;
		});
		const finish = vi.fn(async () => undefined);
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Hello",
			modelId: "model1",
			completionTurn: { segmentId: "s", getSnapshot: () => null, finish },
		});
		mockCreateMessage.mockReset();
		mockCreateMessage
			.mockImplementationOnce(async () => ({
				id: "user-saved",
				role: "user",
				content: "Hello",
				timestamp: Date.now(),
			}))
			.mockImplementationOnce(async () => {
				await held;
				return {
					id: "assistant-saved",
					role: "assistant",
					content: "Hello",
					timestamp: Date.now(),
				};
			});
		const response = POST(
			makeEvent({
				message: "Hello",
				conversationId: "conv-1",
				streamId: "plain-pending",
			}),
		);
		await vi.advanceTimersByTimeAsync(1000 + TURN_FINALIZATION_WINDOW_MS);
		const res = await response;
		expect(res.status).toBe(202);
		expect(await res.json()).toMatchObject({
			streamId: "plain-pending",
			conversationId: "conv-1",
			segmentId: "s",
			observation: { state: "pending" },
		});
		expect(finish).not.toHaveBeenCalled();
		release();
		await vi.advanceTimersByTimeAsync(0);
		expect(finish).toHaveBeenCalledExactlyOnceWith("assistant-saved");
	});

	// The model engine legally uses its time up to the deadline the route gives it
	// (`requestTimeoutMs` after the request started, no more). Finalization (the
	// language call after the reply, the save) comes after it and has its own
	// window, so a reply whose model work ends at the deadline is still saved.
	it.each([
		["ends just before the engine deadline", 500],
		["is cut at the engine deadline", 0],
	])("saves a reply whose model work %s", async (_name, endsBefore) => {
		vi.useFakeTimers();
		configMockState.requestTimeoutMs = 5000;
		seedConversationTurn(mockGetConversation, mockCreateMessage);
		const started = Date.now();
		let engineDeadline = 0;
		const finish = vi.fn(async () => undefined);
		mockRunPlainNormalChatSendModel.mockImplementation(
			async (params: { completionDeadlineAt: number }) => {
				engineDeadline = params.completionDeadlineAt;
				await new Promise((resolve) =>
					setTimeout(resolve, engineDeadline - endsBefore - Date.now()),
				);
				return {
					text: "Hello from the closing allowance",
					modelId: "model1",
					modelDisplayName: "Model 1",
					providerUsage: null,
					completionTurn: { segmentId: "s", getSnapshot: () => null, finish },
				};
			},
		);
		// The control-model call that names the conversation's language after the
		// reply takes a second, past the engine deadline.
		mockReadConversationLanguage.mockImplementation(
			() => new Promise((resolve) => setTimeout(() => resolve(null), 1000)),
		);
		const response = POST(
			makeEvent({ message: "Hello", conversationId: "conv-1" }),
		);
		await vi.advanceTimersByTimeAsync(5000 + TURN_FINALIZATION_WINDOW_MS);
		const res = await response;
		// The engine got requestTimeoutMs of model time and not a millisecond more.
		expect(engineDeadline - started).toBe(5000);
		expect(res.status).toBe(200);
		expect((await res.json()).response.text).toBe(
			"Hello from the closing allowance",
		);
		expect(
			mockCreateMessage.mock.calls.filter((call) => call[1] === "assistant"),
		).toHaveLength(1);
		expect(finish).toHaveBeenCalledTimes(1);
	});
	it("still answers a hung finalization with an explicit failure when the finalization window closes, and not before", async () => {
		vi.useFakeTimers();
		configMockState.requestTimeoutMs = 5000;
		seedConversationTurn(mockGetConversation, mockCreateMessage);
		const finish = vi.fn(async () => undefined);
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Hello",
			modelId: "model1",
			modelDisplayName: "Model 1",
			providerUsage: null,
			completionTurn: { segmentId: "s", getSnapshot: () => null, finish },
		});
		// The language call after the reply never answers.
		mockReadConversationLanguage.mockImplementation(
			() => new Promise(() => {}),
		);
		let settled = false;
		const response = Promise.resolve(
			POST(makeEvent({ message: "Hello", conversationId: "conv-1" })),
		).finally(() => {
			settled = true;
		});
		await vi.advanceTimersByTimeAsync(5000 + TURN_FINALIZATION_WINDOW_MS - 1);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect((await response).status).toBe(502);
		// A timeout before the commit starts fences the save for good.
		expect(mockCreateMessage).not.toHaveBeenCalled();
		expect(finish).toHaveBeenCalledTimes(1);
	});

	it.each([
		["incomplete", "content_filter", "Partial answer"],
		["failed", "transport_error", ""],
		["stopped", "user_stop", "Partial answer"],
		["delivered", "tool_budget", ""],
	] as const)(
		"exposes structured plain completion %s without changing text",
		async (outcome, stopCause, text) => {
			seedConversationTurn(mockGetConversation, mockCreateMessage);
			const terminal = {
				version: 1,
				turnId: "t",
				segmentId: "s",
				phase: "working",
				outcome,
				stopCause,
				workingStopCause: stopCause,
				closingAttempted: false,
			};
			const finish = vi.fn(async () => undefined);
			mockRunPlainNormalChatSendModel.mockResolvedValue({
				text,
				modelId: "model1",
				modelDisplayName: "Model 1",
				providerUsage: null,
				completionTurn: {
					segmentId: "s",
					getSnapshot: () => ({
						segmentId: "s",
						events: [],
						completion: terminal,
					}),
					finish,
				},
			});
			const response = await POST(
				makeEvent({ message: "Hello", conversationId: "conv-1" }),
			);
			const data = await response.json();
			expect(response.status).toBe(200);
			expect(data.response.text).toBe(text);
			expect(data.completion).toEqual(terminal);
			if (outcome === "delivered") expect(data.warning).toBeUndefined();
			else
				expect(data.warning).toEqual({
					code: "normal_chat_completion",
					outcome,
					stopCause,
				});
			expect(finish).toHaveBeenCalled();
		},
	);

	it("persists the plain prepared tool timeline with the canonical answer", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage);
		const call = {
			callId: "python-391",
			name: "run_python",
			input: { code: "print(17 * 23)" },
			status: "done",
			outputSummary: "run_python finished: exit code 0.",
			resultDigest: "stdout: 391",
			metadata: { ok: true, exitCode: 0 },
		};
		const timeline = [{ type: "tool_call", ...call }];
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "PRODUCT391",
			modelId: "model1",
			modelDisplayName: "Model 1",
			toolCalls: [call],
			normalChatToolCalls: [call],
			serverSegments: timeline,
		});
		const response = await POST(
			makeEvent({
				message: "Multiply 17 by 23 using Python.",
				conversationId: "conv-1",
			}),
		);
		expect(response.status).toBe(200);
		expect((await response.json()).response.text).toBe("PRODUCT391");
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"PRODUCT391",
			undefined,
			timeline,
			expect.any(Object),
		);
	});

	it("returns AI response text for a valid request", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Hello" },
			assistantMessage: { content: "Hello from AI!" },
		});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Hello from AI!",
			rawResponse: {},
			contextStatus: undefined,
		});

		const event = makeEvent({ message: "Hello", conversationId: "conv-1" });
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(data.response.text).toBe("Hello from AI!");
		expect(data.conversationId).toBe("conv-1");
		expect(mockRunPlainNormalChatSendModel).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Hello",
				conversationId: "conv-1",
				modelId: "model1",
				user: {
					id: "user-1",
					displayName: undefined,
					email: "test@example.com",
				},
				attachmentIds: [],
			}),
		);
	});

	it("short-circuits Atlas kickoff through the Atlas intake facade and persists the canned assistant message", async () => {
		mockSubmitAtlasJobIntake.mockResolvedValueOnce({
			job: {
				id: "atlas-job-1",
				conversationId: "conv-1",
				assistantMessageId: null,
				status: "queued",
				stage: "queued",
				progress: { percent: 0, stage: "queued", details: { queries: [] } },
				sourceCounts: { local: 0, web: 0, accepted: 0, rejected: 0 },
				usage: {
					inputTokens: 0,
					outputTokens: 0,
					totalTokens: 0,
					costUsdMicros: 0,
				},
				outputs: {
					fileProductionJobId: null,
					htmlChatGeneratedFileId: null,
					pdfChatGeneratedFileId: null,
					markdownChatGeneratedFileId: null,
				},
				error: null,
				title: "Atlas research",
				profile: "overview",
				action: "create",
				parentAtlasJobId: null,
				createdAt: 1,
				updatedAt: 1,
				completedAt: null,
			},
			reused: false,
			idempotencyKey: "atlas-key",
			normalizedQueryHash: "query-hash",
		});
		mockLinkAtlasJobAssistantMessage.mockResolvedValueOnce({
			id: "atlas-job-1",
			status: "queued",
			profile: "overview",
			assistantMessageId: "assistant-msg-1",
		});
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Research Atlas transport" },
			assistantMessage: {
				content: "",
			},
		});

		const response = await POST(
			makeEvent({
				message: "Research Atlas transport",
				conversationId: "conv-1",
				atlasMode: true,
				atlasProfile: "overview",
				clientAtlasTurnId: "client-atlas-1",
				forceWebSearch: true,
				reasoningDepth: "max",
				pendingSkill: {
					id: "skill-1",
					ownership: "user",
					displayName: "Ignored skill",
				},
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(data).toEqual(
			expect.objectContaining({
				response: {
					text: "",
				},
				conversationId: "conv-1",
				atlasJob: expect.objectContaining({
					id: "atlas-job-1",
					status: "queued",
					profile: "overview",
				}),
			}),
		);
		expect(mockSubmitAtlasJobIntake).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			query: "Research Atlas transport",
			profile: "overview",
			action: "create",
			parentAtlasJobId: null,
			clientAtlasTurnId: "client-atlas-1",
			// D1 routing: every new job is stamped pipeline v3 internally by the
			// ledger (Phase B); the send route no longer resolves or passes it.
		});
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
		// The route wakes nothing: linking the saved reply to the job is what makes
		// the job claimable, and the link wakes the job engine.
		expect(mockLinkAtlasJobAssistantMessage).toHaveBeenCalledOnce();
		expect(mockLinkAtlasJobAssistantMessage).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			jobId: "atlas-job-1",
			assistantMessageId: expect.any(String),
		});
		expect(mockResolveReasoningDepthSelection).not.toHaveBeenCalled();
		expect(mockAssertPromptReadyAttachments).not.toHaveBeenCalled();
		expect(mockAddConversationLinkedContextSources).not.toHaveBeenCalled();
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"",
			undefined,
			undefined,
			expect.objectContaining({
				atlas: expect.objectContaining({ jobId: "atlas-job-1" }),
			}),
		);
	});

	it("reuses a linked Atlas kickoff without creating another assistant message or applying normal stream capacity", async () => {
		mockSubmitAtlasJobIntake.mockResolvedValueOnce({
			job: {
				id: "atlas-job-1",
				conversationId: "conv-1",
				assistantMessageId: "assistant-msg-existing",
				status: "queued",
				stage: "queued",
				progress: { percent: 0, stage: "queued", details: { queries: [] } },
				sourceCounts: { local: 0, web: 0, accepted: 0, rejected: 0 },
				usage: {
					inputTokens: 0,
					outputTokens: 0,
					totalTokens: 0,
					costUsdMicros: 0,
				},
				outputs: {
					fileProductionJobId: null,
					htmlChatGeneratedFileId: null,
					pdfChatGeneratedFileId: null,
					markdownChatGeneratedFileId: null,
				},
				error: null,
				title: "Atlas research",
				profile: "overview",
				action: "create",
				parentAtlasJobId: null,
				createdAt: 1,
				updatedAt: 1,
				completedAt: null,
			},
			reused: true,
			idempotencyKey: "atlas-key",
			normalizedQueryHash: "query-hash",
		});

		const response = await POST(
			makeEvent({
				message: "Research Atlas transport",
				conversationId: "conv-1",
				atlasMode: true,
				atlasProfile: "overview",
				clientAtlasTurnId: "client-atlas-1",
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(data.atlasJob).toEqual(
			expect.objectContaining({
				id: "atlas-job-1",
				assistantMessageId: "assistant-msg-existing",
				action: "create",
			}),
		);
		expect(mockCheckStreamCapacity).not.toHaveBeenCalled();
		expect(mockCreateMessage).not.toHaveBeenCalled();
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	// "Ask me first": the chat holds a saved question that waits. Both branches of
	// the route turn a new message away with the code the stream route uses, before
	// a message is written or a model or an Atlas job is started.
	it("refuses an Atlas kickoff and a plain send while a question waits", async () => {
		const waiting = await seedWaitingAskQuestion();
		try {
			const user = { id: waiting.userId, email: "test@example.com" };
			const refusal = {
				error: "Answer the question Alfy asked before sending a new message",
				code: "QUESTION_WAITING",
			};

			const plain = await POST(
				makeEvent(
					{ message: "Hello", conversationId: waiting.conversationId },
					user,
				),
			);

			expect(plain.status).toBe(409);
			expect(await plain.json()).toEqual(refusal);
			expect(mockCheckStreamCapacity).toHaveBeenCalledWith(waiting.userId);

			const atlas = await POST(
				makeEvent(
					{
						message: "Research Atlas transport",
						conversationId: waiting.conversationId,
						atlasMode: true,
						atlasProfile: "overview",
						clientAtlasTurnId: "client-atlas-waiting",
					},
					user,
				),
			);

			expect(atlas.status).toBe(409);
			expect(await atlas.json()).toEqual(refusal);
			expect(mockSubmitAtlasJobIntake).not.toHaveBeenCalled();
			expect(mockCreateMessage).not.toHaveBeenCalled();
			expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
		} finally {
			await removeSeededAskUser(waiting.userId);
		}
	});

	// D1 routing (Phase B of the v3-only consolidation): the parent lookup for
	// Continue/Revise/Fork stays only for validation — every new job (including
	// the child) is stamped pipeline v3 by the ledger regardless of what the
	// parent ran on, so these two checks are the only gate left in the route.
	describe("D1 routing: Atlas lifecycle parent validation", () => {
		async function seedAtlasParentJob(overrides: {
			status?: string;
			conversationId?: string;
		}) {
			const userId = `atlas-parent-user-${crypto.randomUUID()}`;
			const parentConversationId =
				overrides.conversationId ?? `atlas-parent-conv-${crypto.randomUUID()}`;
			const jobId = `atlas-parent-job-${crypto.randomUUID()}`;
			await db.insert(users).values({
				id: userId,
				email: `${userId}@example.com`,
				passwordHash: "hash",
			});
			await db
				.insert(conversations)
				.values({
					id: parentConversationId,
					userId,
					title: "Parent Atlas conversation",
				})
				.onConflictDoNothing();
			await db.insert(atlasJobs).values({
				id: jobId,
				userId,
				conversationId: parentConversationId,
				action: "create",
				profile: "overview",
				normalizedQueryHash: `hash-${jobId}`,
				clientAtlasTurnId: `turn-${jobId}`,
				idempotencyKey: `atlas:v1:${jobId}`,
				title: "Parent Atlas report",
				status: overrides.status ?? "succeeded",
			});
			return { userId, parentConversationId, jobId };
		}

		it("rejects a Continue whose parent job has not succeeded with 409", async () => {
			const { userId, jobId } = await seedAtlasParentJob({
				status: "running",
				conversationId: "conv-1",
			});
			seedConversation(mockGetConversation);

			const response = await POST(
				makeEvent(
					{
						message: "Continue researching",
						conversationId: "conv-1",
						atlasMode: true,
						atlasProfile: "overview",
						atlasAction: "continue",
						parentAtlasId: jobId,
						clientAtlasTurnId: "client-atlas-continue",
					},
					{ id: userId, email: "test@example.com" },
				),
			);

			expect(response.status).toBe(409);
			expect(mockSubmitAtlasJobIntake).not.toHaveBeenCalled();
		});

		it("rejects a Continue whose parent job belongs to another conversation with 409", async () => {
			const { userId, jobId } = await seedAtlasParentJob({
				status: "succeeded",
			});
			seedConversation(mockGetConversation);

			const response = await POST(
				makeEvent(
					{
						message: "Continue researching",
						conversationId: "conv-1",
						atlasMode: true,
						atlasProfile: "overview",
						atlasAction: "continue",
						parentAtlasId: jobId,
						clientAtlasTurnId: "client-atlas-continue-2",
					},
					{ id: userId, email: "test@example.com" },
				),
			);

			expect(response.status).toBe(409);
			expect(mockSubmitAtlasJobIntake).not.toHaveBeenCalled();
		});

		it("rejects a Continue whose parent job belongs to another user with 409", async () => {
			const { jobId } = await seedAtlasParentJob({
				status: "succeeded",
				conversationId: "conv-1",
			});
			seedConversation(mockGetConversation);

			const response = await POST(
				makeEvent({
					message: "Continue researching",
					conversationId: "conv-1",
					atlasMode: true,
					atlasProfile: "overview",
					atlasAction: "continue",
					parentAtlasId: jobId,
					clientAtlasTurnId: "client-atlas-continue-3",
				}),
			);

			expect(response.status).toBe(409);
			expect(mockSubmitAtlasJobIntake).not.toHaveBeenCalled();
		});

		it("admits a Continue on a succeeded same-user, same-conversation parent without passing a pipeline", async () => {
			const { userId, jobId } = await seedAtlasParentJob({
				status: "succeeded",
				conversationId: "conv-1",
			});
			seedConversation(mockGetConversation);
			mockSubmitAtlasJobIntake.mockRejectedValueOnce(
				new Error("intake reached"),
			);

			await POST(
				makeEvent(
					{
						message: "Continue researching",
						conversationId: "conv-1",
						atlasMode: true,
						atlasProfile: "overview",
						atlasAction: "continue",
						parentAtlasId: jobId,
						clientAtlasTurnId: "client-atlas-continue-4",
					},
					{ id: userId, email: "test@example.com" },
				),
			);

			expect(mockSubmitAtlasJobIntake).toHaveBeenCalledOnce();
			const intake = mockSubmitAtlasJobIntake.mock.calls[0]?.[0] as Record<
				string,
				unknown
			>;
			expect(intake).toMatchObject({
				userId,
				conversationId: "conv-1",
				action: "continue",
				parentAtlasJobId: jobId,
			});
			expect(intake).not.toHaveProperty("pipelineVersion");
		});
	});

	describe("Atlas admin error language", () => {
		// runAtlasSendTurn's own two admin error strings (ATLAS_DISABLED,
		// ATLAS_PARALLEL_REQUIRED) and its kickoff message are the app's own
		// words, not a reply the model wrote: they are chrome, so they follow the
		// account's UI language whatever the opening message says (owner
		// decision, 2026-10-13: no code reads the message and guesses a language).
		//
		// The base getConfig() mock (set up in the vi.mock("$lib/server/config-
		// store", ...) factory above) reads composerCommandRegistryEnabled off
		// the mutable configMockState, not a static value — other tests in this
		// file flip that flag directly. Captured here (at describe-collection
		// time, before any test has had a chance to override it) so afterEach
		// can restore the SAME dynamic implementation rather than freezing a
		// static snapshot that would desync from configMockState for every test
		// that runs after this block.
		const originalGetConfigImpl = vi.mocked(getConfig).getMockImplementation();

		function atlasConfigOverride(
			overrides: Partial<ReturnType<typeof getConfig>>,
		) {
			return {
				...originalGetConfigImpl?.(),
				...overrides,
			} as ReturnType<typeof getConfig>;
		}

		afterEach(() => {
			if (originalGetConfigImpl) {
				vi.mocked(getConfig).mockImplementation(originalGetConfigImpl);
			}
		});

		it("returns the Hungarian ATLAS_DISABLED message for a Hungarian-UI user", async () => {
			vi.mocked(getConfig).mockImplementation(() =>
				atlasConfigOverride({ atlasWorkerEnabled: false }),
			);

			const response = await POST(
				makeEvent(
					{
						message: "ok",
						conversationId: "conv-atlas-lang-hu",
						atlasMode: true,
						atlasProfile: "overview",
						clientAtlasTurnId: "client-atlas-lang-hu",
					},
					{
						id: "atlas-lang-user-hu",
						email: "test@example.com",
						uiLanguage: "hu",
					},
				),
			);

			expect(response.status).toBe(503);
			const body = await response.json();
			expect(body.code).toBe("ATLAS_DISABLED");
			expect(body.error).toBe("Az Atlas jelenleg ki van kapcsolva.");
		});

		it("returns the English ATLAS_DISABLED message for an English-UI user", async () => {
			vi.mocked(getConfig).mockImplementation(() =>
				atlasConfigOverride({ atlasWorkerEnabled: false }),
			);

			const response = await POST(
				makeEvent(
					{
						message: "ok",
						conversationId: "conv-atlas-lang-en",
						atlasMode: true,
						atlasProfile: "overview",
						clientAtlasTurnId: "client-atlas-lang-en",
					},
					{
						id: "atlas-lang-user-en",
						email: "test@example.com",
						uiLanguage: "en",
					},
				),
			);

			expect(response.status).toBe(503);
			const body = await response.json();
			expect(body.code).toBe("ATLAS_DISABLED");
			expect(body.error).toBe("Atlas is currently disabled.");
		});

		it("returns the Hungarian ATLAS_PARALLEL_REQUIRED message for a Hungarian-UI user", async () => {
			vi.mocked(getConfig).mockImplementation(() =>
				atlasConfigOverride({ parallelApiKey: "" }),
			);

			const response = await POST(
				makeEvent(
					{
						message: "ok",
						conversationId: "conv-atlas-lang-parallel-hu",
						atlasMode: true,
						atlasProfile: "overview",
						clientAtlasTurnId: "client-atlas-lang-parallel-hu",
					},
					{
						id: "atlas-lang-user-parallel-hu",
						email: "test@example.com",
						uiLanguage: "hu",
					},
				),
			);

			expect(response.status).toBe(503);
			const body = await response.json();
			expect(body.code).toBe("ATLAS_PARALLEL_REQUIRED");
			expect(body.error).toBe(
				"Az Atlas használatához be kell állítani a Parallel keresést.",
			);
		});

		it("follows the account's UI language, not the language of the opening message", async () => {
			vi.mocked(getConfig).mockImplementation(() =>
				atlasConfigOverride({ atlasWorkerEnabled: false }),
			);

			const response = await POST(
				makeEvent(
					{
						message: "Szia, kérlek kutass utána ennek a témának",
						conversationId: "conv-atlas-lang-clear-hu",
						atlasMode: true,
						atlasProfile: "overview",
						clientAtlasTurnId: "client-atlas-lang-clear-hu",
					},
					{
						id: "atlas-lang-user-clear-hu",
						email: "test@example.com",
						uiLanguage: "en",
					},
				),
			);

			expect(response.status).toBe(503);
			const body = await response.json();
			expect(body.code).toBe("ATLAS_DISABLED");
			// A Hungarian question from an account shown in English: the error is
			// the app's own sentence, in the account's language.
			expect(body.error).toBe("Atlas is currently disabled.");
		});
	});

	it("persists requested Reasoning Depth metadata for non-stream sends, migrating the legacy 'max' wire value", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Use max depth" },
			assistantMessage: { content: "Max-depth answer" },
		});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Max-depth answer",
			rawResponse: {},
			contextStatus: undefined,
			modelId: "provider:local:model-a",
			modelDisplayName: "Provider Model A",
			providerUsage: null,
		});

		const response = await POST(
			makeEvent({
				message: "Use max depth",
				conversationId: "conv-1",
				// Legacy wire value from an old client — ADR-0061 maps this to
				// the "thorough" toggle, applied as the "standard" profile.
				reasoningDepth: "max",
			}),
		);

		expect(response.status).toBe(200);
		expect(mockRunPlainNormalChatSendModel).toHaveBeenCalledWith(
			expect.objectContaining({
				depthMetadata: expect.objectContaining({
					requested: "thorough",
					appliedProfile: "standard",
				}),
			}),
		);
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"Max-depth answer",
			undefined,
			undefined,
			expect.objectContaining({
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "standard",
					fallback: false,
					modelId: "provider:local:model-a",
					modelDisplayName: "Provider Model A",
				},
			}),
		);
	});

	// What is written after the reply is in the language of the conversation for
	// the person (chat-turn/reply-language.ts): named once, after the reply, and
	// stored on the assistant message beside what the reply's own words read as
	// (the rail headline is written in it: finalize.test.ts). The account's UI
	// language is only the last fallback.
	it("names the language of the conversation and stores it on the message, beside what the reply reads as", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Tell me what to do this weekend" },
			assistantMessage: { content: "Hungarian answer" },
		});
		// The person writes English; the model answered in Hungarian (the failure
		// the owner asked never to see): the record says both.
		mockReadConversationLanguage.mockResolvedValue("en");
		const hungarianReply =
			"Természetesen segítek. Először gyűjtsd össze, hogy mi az, ami nem fér bele a határidőbe, aztán döntsd el, hogy melyiket lehet kihagyni, mert nem minden egyformán fontos, és nem kell mindent megcsinálnod.";
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: hungarianReply,
			rawResponse: {},
			contextStatus: undefined,
			modelId: "provider:local:model-a",
			modelDisplayName: "Provider Model A",
			providerUsage: null,
		});

		const response = await POST(
			makeEvent(
				{
					message: "Tell me what to do this weekend",
					conversationId: "conv-1",
				},
				{ id: "user-1", email: "test@example.com", uiLanguage: "en" },
			),
		);

		expect(response.status).toBe(200);
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			hungarianReply,
			undefined,
			undefined,
			expect.objectContaining({
				conversationLanguage: "en",
				replyLanguage: "hu",
			}),
		);
		expect(mockReadConversationLanguage).toHaveBeenCalledWith(
			expect.objectContaining({
				latestUserMessage: "Tell me what to do this weekend",
				reply: hungarianReply,
			}),
		);
	});

	it("persists classifier-resolved Auto Reasoning Depth metadata for non-stream sends", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Compare migration strategies" },
			assistantMessage: { content: "Extended-depth answer" },
		});
		mockResolveReasoningDepthSelection.mockResolvedValueOnce({
			metadata: {
				requested: "auto",
				appliedProfile: "extended",
				fallback: false,
				classifierSource: "control_model",
				modelId: "model1",
				modelDisplayName: "Model 1",
			},
		});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Extended-depth answer",
			rawResponse: {},
			contextStatus: undefined,
			modelId: "provider:local:model-a",
			modelDisplayName: "Provider Model A",
			providerUsage: null,
			depthMetadata: {
				requested: "auto",
				appliedProfile: "extended",
				fallback: false,
				classifierSource: "control_model",
				modelId: "provider:local:model-a",
				modelDisplayName: "Provider Model A",
				appliedEffort: {
					dimensions: ["provider_reasoning", "tool_steps"],
					providerReasoning: {
						thinkingMode: "on",
						reasoningEffort: "medium",
						supported: true,
						constrained: false,
					},
					tools: {
						maxToolSteps: 18,
						maxWebSources: 6,
						sourceExpansion: false,
					},
				},
			},
		});

		const response = await POST(
			makeEvent({
				message: "Compare migration strategies",
				conversationId: "conv-1",
				reasoningDepth: "auto",
			}),
		);

		expect(response.status).toBe(200);
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"Extended-depth answer",
			undefined,
			undefined,
			expect.objectContaining({
				depthMetadata: {
					requested: "auto",
					appliedProfile: "extended",
					fallback: false,
					classifierSource: "control_model",
					modelId: "provider:local:model-a",
					modelDisplayName: "Provider Model A",
					appliedEffort: expect.objectContaining({
						providerReasoning: expect.objectContaining({
							reasoningEffort: "medium",
						}),
						tools: expect.objectContaining({
							maxToolSteps: 18,
							maxWebSources: 6,
						}),
					}),
				},
			}),
		);
	});

	it("logs which chat's send failed and none of its text", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage);
		const configured = vi.mocked(getConfig).getMockImplementation();
		const config = { ...getConfig(), attachmentTraceDebug: true };
		vi.mocked(getConfig).mockImplementation(() => config);
		mockRunPlainNormalChatSendModel.mockRejectedValue(
			refusalRepeatingInput(422),
		);
		const log = captureServerLog();
		try {
			await POST(
				makeEvent({
					message: "Use this file",
					conversationId: "conv-1",
					attachmentIds: ["artifact-1"],
				}),
			);
		} finally {
			log.restore();
			if (configured) vi.mocked(getConfig).mockImplementation(configured);
		}

		expect(log.text()).not.toContain(MARKED_TEXT);
		expect(log.text()).toContain("Normal Chat Model Run send error");
		expect(log.text()).toContain("send_failure");
		expect(log.text()).toContain("conv-1");
		expect(log.text()).toContain("422");
	});

	it("returns the saved identity and separate effective failure when send association fails", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage);
		const modelCompletion = {
			version: 1,
			turnId: "t",
			segmentId: "s",
			phase: "working",
			outcome: "answered",
			stopCause: "natural_stop",
			workingStopCause: "natural_stop",
			closingAttempted: false,
		};
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Actual answer",
			toolCalls: [],
			normalChatToolCalls: [
				{
					name: "produce_file",
					input: {},
					status: "failed",
					metadata: { jobId: "new-job", ok: false, evidenceReady: false },
				},
			],
			modelId: "model1",
			modelDisplayName: "Model 1",
			providerUsage: null,
			completionTurn: {
				segmentId: "s",
				getSnapshot: () => ({
					turnId: "t",
					segmentId: "s",
					events: [],
					completion: modelCompletion,
				}),
				finish: vi.fn(async () => undefined),
			},
		});
		mockListFileProductionJobs.mockResolvedValue([
			{ id: "new-job", files: [] },
		]);
		mockAssignFileProductionJobs.mockRejectedValueOnce(
			new Error("association unavailable"),
		);
		const marker = {
			version: 1 as const,
			status: "failed" as const,
			cause: "file_association_failed" as const,
			wasStopped: false,
		};
		const ledger = await import("$lib/server/services/chat-turn/turn-ledger");
		const writer = vi
			.spyOn(ledger, "recordFileAssociationFailure")
			.mockReturnValue(marker);
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		try {
			const response = await POST(
				makeEvent({ message: "Make file", conversationId: "conv-1" }),
			);
			expect(response.status).toBe(502);
			expect(writer).toHaveBeenCalledTimes(1);
			expect(errorSpy.mock.calls.at(-1)?.[1]).toEqual({
				conversationId: "conv-1",
				error: {
					name: "FileAssociationFinalizationError",
					cause: "unknown",
					at: expect.any(Array),
				},
				assistantMessageId: expect.any(String),
				normalChatFinalization: expect.any(Object),
			});
			expect(await response.json()).toMatchObject({
				assistantMessageId: "assistant-msg",
				normalChatFinalization: marker,
				modelCompletion,
				response: { text: "Actual answer" },
				completion: { outcome: "failed" },
			});
			expect(mockRunPlainNormalChatSendModel).toHaveBeenCalledTimes(1);
		} finally {
			writer.mockRestore();
			errorSpy.mockRestore();
		}
	});

	it("assigns file-production jobs created during non-stream sends to the persisted assistant message", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Create a report" },
			assistantMessage: { content: "Done." },
		});
		mockListFileProductionJobs.mockResolvedValue([
			{ id: "job-existing", files: [] },
			{ id: "post-start-foreign", files: [] },
			{ id: "job-new", files: [{ id: "file-new" }] },
		]);
		mockGetChatFilesForAssistantMessage.mockResolvedValueOnce([
			{
				id: "file-new",
				name: "report.pdf",
				filename: "report.pdf",
			},
		]);
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Done.",
			toolCalls: [],
			normalChatToolCalls: [
				{
					name: "produce_file",
					input: {},
					status: "failed",
					metadata: { jobId: "job-new", ok: false, evidenceReady: false },
				},
			],
			rawResponse: {},
			contextStatus: undefined,
		});

		const response = await POST(
			makeEvent({ message: "Create a report", conversationId: "conv-1" }),
		);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(mockListFileProductionJobs).toHaveBeenNthCalledWith(
			1,
			"user-1",
			"conv-1",
			{ includeDismissed: true },
		);
		expect(
			mockListFileProductionJobs.mock.invocationCallOrder[0],
		).toBeGreaterThan(
			mockRunPlainNormalChatSendModel.mock.invocationCallOrder[0],
		);
		expect(mockAssignFileProductionJobs).toHaveBeenCalledWith(
			"user-1",
			"conv-1",
			"assistant-msg",
			["job-new"],
		);
		expect(mockSyncGeneratedFilesToMemory).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			assistantMessageId: "assistant-msg",
			fileIds: ["file-new"],
			assistantResponse: "Done.",
		});
		expect(data.generatedFiles).toEqual([
			expect.objectContaining({ id: "file-new", filename: "report.pdf" }),
		]);
	});

	it("persists prefetched forced web-search tool calls for send evidence", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "What changed today?" },
			assistantMessage: { content: "Grounded answer" },
		});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Grounded answer",
			rawResponse: {},
			contextStatus: undefined,
			modelId: "model1",
			modelDisplayName: "Model 1",
			prefetchedToolCalls: [
				{
					callId: "server-prefetch:research_web:test",
					name: "research_web",
					input: { query: "What changed today?" },
					status: "done",
					outputSummary: "Server-prefetched 1 web source.",
					sourceType: "web",
					candidates: [
						{
							id: "source-1",
							title: "Source One",
							url: "https://example.com/source",
							snippet: "Fresh source snippet",
							sourceType: "web",
							material: true,
						},
					],
				},
			],
			toolCalls: [
				{
					callId: "server-prefetch:research_web:test",
					name: "research_web",
					input: { query: "What changed today?" },
					status: "done",
					outputSummary: "Server-prefetched 1 web source.",
					sourceType: "web",
					candidates: [
						{
							id: "source-1",
							title: "Source One",
							url: "https://example.com/source",
							snippet: "Fresh source snippet",
							sourceType: "web",
							material: true,
						},
					],
				},
				{
					callId: "call-produce-success",
					name: "produce_file",
					input: { requestTitle: "Successful report" },
					status: "done",
					outputSummary: "File production job job-success queued.",
					sourceType: "tool",
					metadata: {
						ok: true,
						jobId: "job-success",
					},
				},
				{
					callId: "call-produce-failed",
					name: "produce_file",
					input: { requestTitle: "Failed report" },
					status: "done",
					outputSummary: "FAILED_TOOL_OUTPUT_SHOULD_NOT_BE_EVIDENCE",
					sourceType: "tool",
					metadata: {
						ok: false,
						evidenceReady: false,
						intakeStatus: 500,
					},
				},
			],
		});

		mockListFileProductionJobs.mockResolvedValue([
			{ id: "job-success", files: [] },
			{ id: "concurrent-foreign", files: [] },
		]);

		const event = makeEvent({
			message: "What changed today?",
			conversationId: "conv-1",
			forceWebSearch: true,
		});
		const response = await POST(event);

		expect(response.status).toBe(200);
		expect(mockRunPlainNormalChatSendModel).toHaveBeenCalledWith(
			expect.objectContaining({
				userId: "user-1",
				message: "What changed today?",
				conversationId: "conv-1",
				modelId: "model1",
				forceWebSearch: true,
			}),
		);
		await vi.waitFor(() => {
			expect(mockUpdateMessageEvidence).toHaveBeenCalledWith(
				"assistant-msg",
				expect.objectContaining({
					evidenceStatus: "ready",
					evidenceSummary: expect.objectContaining({
						structuredWebSearch: true,
						groups: expect.arrayContaining([
							expect.objectContaining({
								sourceType: "web",
								items: expect.arrayContaining([
									expect.objectContaining({
										title: "Source One",
										url: "https://example.com/source",
									}),
								]),
							}),
						]),
					}),
				}),
			);
		});
		const evidencePayload = mockUpdateMessageEvidence.mock.calls.find(
			([messageId]) => messageId === "assistant-msg",
		)?.[1];
		expect(JSON.stringify(evidencePayload)).toContain(
			"File production job job-success queued.",
		);
		expect(JSON.stringify(evidencePayload)).not.toContain(
			"FAILED_TOOL_OUTPUT_SHOULD_NOT_BE_EVIDENCE",
		);
		// The forced `/web` is recorded with the assistant message as the
		// user's choice for this turn.
		expect(mockCreateMessage.mock.calls[1]?.[5]).toMatchObject({
			userIntent: { webSearch: true },
		});
	});

	it("returns the same visible web text that it persists while storing citation audit metadata", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Check the current docs" },
			assistantMessage: { content: "Grounded answer without links" },
		});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Grounded answer without links",
			rawResponse: {},
			contextStatus: undefined,
			modelId: "model1",
			modelDisplayName: "Model 1",
			toolCalls: [
				{
					callId: "call-web",
					name: "research_web",
					input: { query: "Check the current docs" },
					status: "done",
					outputSummary: "Found 1 source.",
					sourceType: "web",
					candidates: [
						{
							id: "source-1",
							title: "Current Docs",
							url: "https://example.com/docs",
							snippet: "Current documentation excerpt",
							sourceType: "web",
							material: true,
						},
					],
				},
			],
		});

		const response = await POST(
			makeEvent({
				message: "Check the current docs",
				conversationId: "conv-1",
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(data.response.text).toContain("Grounded answer without links");
		expect(data.response.text).not.toContain("Source check:");
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			data.response.text,
			undefined,
			undefined,
			expect.any(Object),
		);
		expect(mockUpdateMessageWebCitationAudit).toHaveBeenCalledWith(
			"assistant-msg",
			expect.objectContaining({
				status: "missing_citations",
				retrievedSourceCount: 1,
				noticeAppended: false,
			}),
		);
	});

	it("does not ship a contextSources projection in the send response", async () => {
		seedConversationTurn(mockGetConversation, mockCreateMessage, {
			userMessage: { content: "Hello" },
			assistantMessage: { content: "Hello from AI!" },
		});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Hello from AI!",
			rawResponse: {},
			contextStatus: undefined,
		});
		// A project reference is deliberately available: the response must stay
		// projection-free even when the folder lookup succeeds.
		mockGetProjectReferenceContext.mockResolvedValueOnce({
			source: "project_folder",
			projectId: "folder-1",
			projectName: "Launch folder",
			entries: [
				{
					conversationId: "conv-sibling-1",
					title: "Pricing notes",
					objective: null,
					summary: "Stable pricing brief.",
				},
			],
			omittedSiblingCount: 0,
		});

		const response = await POST(
			makeEvent({ message: "Hello", conversationId: "conv-1" }),
		);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(data).not.toHaveProperty("contextSources");
	});

	it("applies linked context sources to normal chat send turns", async () => {
		seedConversation(mockGetConversation);
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Normal chat with linked source",
			rawResponse: {},
			contextStatus: undefined,
		});

		const linkedSources = [
			{ ...linkedSourceFixture, documentOrigin: "uploaded" },
		];
		mockAddConversationLinkedContextSources.mockResolvedValueOnce(
			linkedSources,
		);
		const response = await POST(
			makeEvent({
				message: "Use the linked source normally",
				conversationId: "conv-1",
				linkedSources,
			}),
		);

		expect(response.status).toBe(200);
		const data = await response.json();
		expect(mockAddConversationLinkedContextSources).toHaveBeenCalledWith({
			userId: "user-1",
			conversationId: "conv-1",
			linkedSources,
			attachmentIds: [],
		});
		expect(data).not.toHaveProperty("contextSources");
		expect(mockRunPlainNormalChatSendModel).toHaveBeenCalled();
	});

	it("rejects normal chat linked context sources when Composer Command Registry is disabled", async () => {
		configMockState.composerCommandRegistryEnabled = false;
		seedConversation(mockGetConversation);

		const response = await POST(
			makeEvent({
				message: "Use the linked source normally",
				conversationId: "conv-1",
				linkedSources: [linkedSourceFixture],
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(403);
		expect(data).toMatchObject({
			error: "Composer Command Registry is disabled.",
			code: "composer_commands_disabled",
		});
		expect(mockAddConversationLinkedContextSources).not.toHaveBeenCalled();
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("rejects normal chat pending skills when Composer Command Registry is disabled", async () => {
		configMockState.composerCommandRegistryEnabled = false;
		seedConversation(mockGetConversation);

		const response = await POST(
			makeEvent({
				message: "Use this skill",
				conversationId: "conv-1",
				pendingSkill: {
					id: "skill-1",
					ownership: "user",
					displayName: "Interview coach",
				},
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(403);
		expect(data).toMatchObject({
			error: "Composer Command Registry is disabled.",
			code: "composer_commands_disabled",
		});
		expect(mockResolveEffectiveSkillDefinition).not.toHaveBeenCalled();
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("rejects normal chat when the pending skill is no longer available", async () => {
		seedConversation(mockGetConversation);
		mockResolveEffectiveSkillDefinition.mockResolvedValue({
			...missingPendingSkill,
		});

		const response = await POST(
			makeEvent({
				message: "Use this skill",
				conversationId: "conv-1",
				pendingSkill: {
					id: "skill-1",
					ownership: "user",
					displayName: "Interview coach",
				},
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(409);
		expect(data).toMatchObject({
			error: "Selected skill is no longer available.",
			code: "pending_skill_unavailable",
		});
		expect(mockResolveEffectiveSkillDefinition).toHaveBeenCalledWith("user-1", {
			id: "skill-1",
			ownership: "user",
		});
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("rejects normal chat when the pending skill definition disappears after summary validation", async () => {
		seedConversation(mockGetConversation);
		mockResolveEffectiveSkillDefinition.mockResolvedValue({
			...missingPendingSkill,
		});

		const response = await POST(
			makeEvent({
				message: "Use this skill",
				conversationId: "conv-1",
				pendingSkill: {
					id: "skill-1",
					ownership: "user",
					displayName: "Interview coach",
				},
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(409);
		expect(data).toMatchObject({
			error: "Selected skill is no longer available.",
			code: "pending_skill_unavailable",
		});
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("forces the pending Skill's instructions into the packet without changing the visible user transcript", async () => {
		seedConversation(mockGetConversation);
		mockCreateMessage
			.mockResolvedValueOnce({
				id: "user-msg",
				role: "user",
				content: "Draft the plan",
				timestamp: Date.now(),
			})
			.mockResolvedValueOnce({
				id: "assistant-msg",
				role: "assistant",
				content: "Question first.",
				timestamp: Date.now(),
			});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Question first.",
			rawResponse: {},
			contextStatus: undefined,
		});
		const linkedSources = [
			{
				...linkedSourceFixture,
				name: "Discovery notes.pdf",
			},
		];
		mockAddConversationLinkedContextSources.mockResolvedValueOnce(
			linkedSources,
		);

		const response = await POST(
			makeEvent({
				message: "  Draft the plan  ",
				conversationId: "conv-1",
				pendingSkill: {
					id: "skill-1",
					ownership: "user",
					displayName: "Interview coach",
				},
				linkedSources,
			}),
		);

		expect(response.status).toBe(200);
		expect(mockRunPlainNormalChatSendModel).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Draft the plan",
				conversationId: "conv-1",
				modelId: "model1",
				pendingSkillInstructions: expect.stringContaining(
					"Ask one concise follow-up before answering.",
				),
			}),
		);
		const options = mockRunPlainNormalChatSendModel.mock.calls.at(-1)?.[0];
		expect(options.pendingSkillInstructions).toContain(
			'Skill "Interview coach" instructions',
		);
		expect(options.pendingSkillInstructions).not.toContain(
			"  Draft the plan  ",
		);
		expect(mockCreateMessage).toHaveBeenNthCalledWith(
			1,
			"conv-1",
			"user",
			"Draft the plan",
		);
		// The skill the USER applied is recorded with the assistant message
		// (see $lib/message-user-intent.ts) — the provenance line reads this,
		// never a `use_skill` tool call. No forced web search: no such key.
		const assistantMetadata = mockCreateMessage.mock.calls[1]?.[5];
		expect(assistantMetadata).toMatchObject({
			userIntent: {
				skill: { id: "skill-1", displayName: "Interview coach" },
			},
		});
		expect(assistantMetadata.userIntent).not.toHaveProperty("webSearch");
	});

	it("treats Skill Control Envelopes as plain assistant output when Composer Command Registry is disabled", async () => {
		configMockState.composerCommandRegistryEnabled = false;
		seedConversation(mockGetConversation);
		mockCreateMessage
			.mockResolvedValueOnce({
				id: "user-msg",
				role: "user",
				content: "Hello",
				timestamp: Date.now(),
			})
			.mockResolvedValueOnce({
				id: "assistant-msg",
				role: "assistant",
				content: "Visible answer.",
				timestamp: Date.now(),
			});
		const envelope = skillControlEnvelope([skillDraftOperation]);
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: `Visible answer.\n${envelope}`,
			rawResponse: {},
			contextStatus: undefined,
		});

		const response = await POST(
			makeEvent({ message: "Hello", conversationId: "conv-1" }),
		);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(data.response.text).toContain("<skill_control_v1>");
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			expect.stringContaining("<skill_control_v1>"),
			undefined,
			undefined,
			expect.not.objectContaining({
				skillControl: expect.anything(),
				skillDrafts: expect.anything(),
			}),
		);
	});

	it("strips Skill Control Envelopes and persists Skill Draft metadata", async () => {
		seedConversation(mockGetConversation);
		mockCreateMessage
			.mockResolvedValueOnce({
				id: "user-msg",
				role: "user",
				content: "Make this a reusable skill",
				timestamp: Date.now(),
			})
			.mockResolvedValueOnce({
				id: "assistant-msg",
				role: "assistant",
				content: "I can make this reusable.",
				timestamp: Date.now(),
			});
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: [
				"I can make this reusable.",
				skillControlEnvelope([skillDraftOperation]),
			].join("\n"),
			rawResponse: {},
			contextStatus: undefined,
		});

		const response = await POST(
			makeEvent({
				message: "Make this a reusable skill",
				conversationId: "conv-1",
			}),
		);
		const data = await response.json();

		expect(response.status).toBe(200);
		expect(data.response.text).toBe("I can make this reusable.");
		expect(mockCreateMessage).toHaveBeenCalledWith(
			"conv-1",
			"assistant",
			"I can make this reusable.",
			undefined,
			undefined,
			expect.objectContaining({
				evidenceStatus: "pending",
				skillDrafts: [
					expect.objectContaining({
						id: skillDraftOperation.draft.id,
						displayName: skillDraftOperation.draft.displayName,
						status: "proposed",
					}),
				],
				skillControl: expect.objectContaining({
					operations: [
						expect.objectContaining({
							operationId: skillDraftOperation.operationId,
						}),
					],
				}),
			}),
		);
	});

	it("passes messages through unchanged", async () => {
		seedConversation(mockGetConversation);
		mockRunPlainNormalChatSendModel.mockResolvedValue({
			text: "Hello from AI!",
			rawResponse: {},
			contextStatus: undefined,
		});

		const event = makeEvent({ message: "Szia", conversationId: "conv-1" });
		const response = await POST(event);
		const data = await response.json();

		expect(mockRunPlainNormalChatSendModel).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Szia",
				conversationId: "conv-1",
				modelId: "model1",
			}),
		);
		expect(data.response.text).toBe("Hello from AI!");
	});

	it("returns 400 when message is empty", async () => {
		const event = makeEvent({ message: "", conversationId: "conv-1" });
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(400);
		expect(data.error).toMatch(/non-empty/i);
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("returns 400 when message is whitespace only", async () => {
		const event = makeEvent({ message: "   ", conversationId: "conv-1" });
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(400);
		expect(data.error).toMatch(/non-empty/i);
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("returns 400 when message exceeds max length", async () => {
		const longMessage = "a".repeat(10001);
		const event = makeEvent({ message: longMessage, conversationId: "conv-1" });
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(400);
		expect(data.error).toMatch(/maximum length/i);
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("returns 404 when conversation does not exist", async () => {
		mockGetConversation.mockResolvedValue(null);

		const event = makeEvent({
			message: "Hello",
			conversationId: "nonexistent-id",
		});
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(404);
		expect(data.error).toMatch(/not found/i);
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("returns 422 when a same-turn attachment is not prompt-ready", async () => {
		seedConversation(mockGetConversation);
		mockAssertPromptReadyAttachments.mockRejectedValue({
			name: "AttachmentReadinessError",
			message: "Attached file is not ready for chat.",
			code: "attachment_not_ready",
			status: 422,
			attachmentIds: ["artifact-1"],
		});

		const event = makeEvent({
			message: "Use this file",
			conversationId: "conv-1",
			attachmentIds: ["artifact-1"],
		});
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(422);
		expect(data.code).toBe("attachment_not_ready");
		expect(data.error).toMatch(/not ready/i);
		expect(mockRunPlainNormalChatSendModel).not.toHaveBeenCalled();
	});

	it("returns 422 when prompt construction fails closed after preflight", async () => {
		seedConversation(mockGetConversation);
		mockRunPlainNormalChatSendModel.mockRejectedValue({
			name: "AttachmentReadinessError",
			message:
				"Attached file content was missing from the final prompt bundle.",
			code: "attachment_not_ready",
			status: 422,
			attachmentIds: ["artifact-1"],
		});

		const event = makeEvent({
			message: "Use this file",
			conversationId: "conv-1",
			attachmentIds: ["artifact-1"],
		});
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(422);
		expect(data.code).toBe("attachment_not_ready");
		expect(data.error).toMatch(/final prompt bundle/i);
	});

	it("returns 502 with a stable errorKey when the model run throws", async () => {
		// E1 — the hard-coded "Failed to get response from AI" sentence is
		// gone; the response now carries a stable `code` (errorKey) classified
		// from the actual cause, matching the stream path's StreamErrorCode
		// vocabulary. Localizing `code` into final copy is an E2 concern.
		seedConversation(mockGetConversation);
		mockRunPlainNormalChatSendModel.mockRejectedValue(
			new Error("Normal chat model run failed"),
		);

		const event = makeEvent({ message: "Hello", conversationId: "conv-1" });
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(502);
		expect(data.code).toBe("backend_failure");
		expect(typeof data.error).toBe("string");
		expect(data.error.length).toBeGreaterThan(0);
	});

	it("classifies a network-shaped model run failure with the network errorKey", async () => {
		seedConversation(mockGetConversation);
		mockRunPlainNormalChatSendModel.mockRejectedValue(
			new Error("fetch failed: ECONNRESET"),
		);

		const event = makeEvent({ message: "Hello", conversationId: "conv-1" });
		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(502);
		expect(data.code).toBe("network");
	});

	it("returns 400 when request body is invalid JSON", async () => {
		const event = buildInvalidJsonEvent("not-valid-json") as Parameters<
			typeof POST
		>[0];

		const response = await POST(event);
		const data = await response.json();

		expect(response.status).toBe(400);
		expect(data.error).toMatch(/invalid json/i);
	});

	// Issue 7.5 — the SEND path's snapshotConversationPendingWrites +
	// finalizeChatTurn's generatedOutputReconciliation.pendingWriteIdsAtStart
	// wiring (routes/api/chat/send/+server.ts) had zero test coverage before
	// this: it's the non-streaming sibling of the STREAM path's
	// pendingWriteIdsAtStart fact (chat-turn/stream-completion.ts).
	describe("pending-write reconciliation", () => {
		it("stamps a new pending write onto the finalized assistant message id", async () => {
			seedConversationTurn(mockGetConversation, mockCreateMessage, {
				userMessage: { content: "Save this to Nextcloud" },
				assistantMessage: { content: "Saved." },
			});
			mockRunPlainNormalChatSendModel.mockResolvedValue({
				text: "Saved.",
				contextStatus: undefined,
			});
			mockListPendingWrites
				.mockResolvedValueOnce([{ id: "pw-existing" }])
				.mockResolvedValueOnce([{ id: "pw-existing" }, { id: "pw-new" }]);

			const event = makeEvent({
				message: "Save this to Nextcloud",
				conversationId: "conv-1",
			});
			const response = await POST(event);

			expect(response.status).toBe(200);
			expect(mockListPendingWrites).toHaveBeenCalledWith("user-1", "conv-1");
			expect(mockAssignPendingWrites).toHaveBeenCalledWith(
				"user-1",
				"conv-1",
				"assistant-msg",
				["pw-new"],
			);
		});

		it("does not stamp anything when the turn creates no new pending write", async () => {
			seedConversationTurn(mockGetConversation, mockCreateMessage, {
				userMessage: { content: "Hello" },
				assistantMessage: { content: "Hello from AI!" },
			});
			mockListPendingWrites.mockResolvedValue([{ id: "pw-existing" }]);

			const event = makeEvent({ message: "Hello", conversationId: "conv-1" });
			const response = await POST(event);

			expect(response.status).toBe(200);
			expect(mockAssignPendingWrites).not.toHaveBeenCalled();
		});

		it("never crashes the request when the pending-write start snapshot query fails", async () => {
			seedConversationTurn(mockGetConversation, mockCreateMessage, {
				userMessage: { content: "Hello" },
				assistantMessage: { content: "Hello from AI!" },
			});
			mockListPendingWrites.mockRejectedValueOnce(
				new Error("pending-write snapshot failed"),
			);
			const warn = vi
				.spyOn(console, "warn")
				.mockImplementation(() => undefined);

			try {
				const event = makeEvent({ message: "Hello", conversationId: "conv-1" });
				const response = await POST(event);
				const data = await response.json();

				expect(response.status).toBe(200);
				expect(data.response.text).toBe("Hello from AI!");
				expect(warn).toHaveBeenCalledWith(
					"[CHAT_SEND] Failed to snapshot pending writes at send start",
					expect.objectContaining({ conversationId: "conv-1" }),
				);
			} finally {
				warn.mockRestore();
			}
		});

		// When the start-of-turn snapshot query fails,
		// snapshotConversationPendingWrites (routes/api/chat/send/+server.ts)
		// now returns `undefined` (not an empty Set), so
		// reconcilePendingWritesForAssistantMessage (chat-turn/finalize.ts)'s
		// `if (!pendingWriteIdsAtStart) return;` guard trips and reconciliation
		// is SKIPPED — a pre-existing pending write from an unrelated earlier
		// turn is NOT mis-stamped onto this turn's assistant message. This
		// matches the STREAM path's undefined-on-unknown fallback
		// (resolvePendingWriteIdsAtStartFact in chat-turn/stream-completion.ts).
		it("does NOT mis-attribute a pre-existing pending write when the start snapshot query fails (fails safe)", async () => {
			seedConversationTurn(mockGetConversation, mockCreateMessage, {
				userMessage: { content: "Hello" },
				assistantMessage: { content: "Hello from AI!" },
			});
			mockListPendingWrites
				.mockRejectedValueOnce(new Error("pending-write snapshot failed"))
				.mockResolvedValueOnce([{ id: "pw-preexisting" }]);
			const warn = vi
				.spyOn(console, "warn")
				.mockImplementation(() => undefined);

			try {
				const event = makeEvent({ message: "Hello", conversationId: "conv-1" });
				const response = await POST(event);

				expect(response.status).toBe(200);
				// Fail-safe: no stamping happens at all when the snapshot is unknown.
				expect(mockAssignPendingWrites).not.toHaveBeenCalled();
			} finally {
				warn.mockRestore();
			}
		});
	});
});
