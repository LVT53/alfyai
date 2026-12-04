// @vitest-environment jsdom
// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import type { ComponentProps } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	applyNormalChatOutputView,
	type NormalChatOutputMessage,
	normalChatOutputView,
} from "$lib/client/normal-chat-output-view";
import { getReadAloud } from "$lib/client/read-aloud/controller";
import chatDict from "$lib/i18n/chat";
import type { InterimThoughtStep } from "$lib/response-activity-types";
import type { AtlasJobCard } from "$lib/server/services/atlas/public-types";
import type { FileProductionJob } from "$lib/server/services/file-production/types";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import type {
	ChatMessage,
	ToolCallFileCard,
} from "$lib/server/services/messages-types";
import { RESPONSE_ACTIVITY_IDS } from "$lib/services/stream-timeline";
import type { AskQuestion, AskQuestionDto } from "$lib/shared/ask-user";
import { createNormalChatOutputAccumulator } from "$lib/shared/normal-chat-output";
import {
	idleReadAloudView,
	setReadAloudAvailable,
	setReadAloudView,
} from "$lib/stores/read-aloud";
import { uiLanguage } from "$lib/stores/settings";
import { clearToasts, toasts } from "$lib/stores/toast";
import { renderMarkdown } from "$lib/utils/markdown-loader";
import { finalizeStreamingMessageList } from "../../../routes/(app)/chat/[conversationId]/_helpers";
import {
	card as imageCard,
	take as imageTake,
} from "../artifacts/image/image-card-fixtures.test-helpers";
import {
	videoCard,
	videoTake,
} from "../artifacts/video/video-card-fixtures.test-helpers";
import MessageBubble from "./MessageBubble.svelte";
import type { ReplyPlace } from "./reply-segments";

const markdownLoaderMock = vi.hoisted(() => ({
	renderMarkdown: vi.fn(async (content: string) =>
		content.replace(/\*\*(.*?)\*\*/g, "$1"),
	),
}));

const atlasKickoffText = "";

const analyticsMock = vi.hoisted(() => ({
	recordFollowUpClicked: vi.fn(),
}));

vi.mock("$lib/client/composer-command-analytics", () => analyticsMock);

function buildAtlasJob(overrides: Partial<AtlasJobCard> = {}): AtlasJobCard {
	return {
		id: "atlas-job-1",
		conversationId: "conv-1",
		assistantMessageId: "assistant-atlas",
		action: "create",
		parentAtlasJobId: null,
		profile: "overview",
		title: "Enterprise search architecture",
		status: "running",
		stage: "search",
		progress: { percent: 25, stage: "search", details: { queries: [] } },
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
		createdAt: 1,
		updatedAt: 1,
		completedAt: null,
		...overrides,
	};
}

vi.mock("$lib/utils/markdown-loader", () => ({
	collectSourceReferenceCandidates: async () => [],
	prepareCodeHighlighting: async () => undefined,
	// The A3 block model: for these prose-only fixtures each message is a single
	// html block whose raw is the full content, so MarkdownRenderer still routes
	// it through the mocked renderMarkdown (which strips ** for assertions).
	parseMarkdownBlocks: async (content: string) =>
		content.trim() ? [{ kind: "html", raw: content }] : [],
	renderCodeBlock: async (content: string) =>
		`<pre><code>${content}</code></pre>`,
	renderHighlightedText: async (content: string) => content,
	renderInlineMarkdown: async (content: string) => content,
	renderMarkdown: markdownLoaderMock.renderMarkdown,
}));

describe("MessageBubble", () => {
	beforeEach(() => {
		markdownLoaderMock.renderMarkdown.mockClear();
		analyticsMock.recordFollowUpClicked.mockClear();
		clearToasts();
		Object.defineProperty(window, "matchMedia", {
			writable: true,
			value: vi.fn().mockImplementation((query: string) => ({
				matches: false,
				media: query,
				onchange: null,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				dispatchEvent: vi.fn(),
			})),
		});
	});

	afterEach(() => {
		clearToasts();
	});

	it.each(["live-finalized", "reload", "observer-finalized"] as const)(
		"renders an empty failed reply scoped to its message: %s",
		(mode) => {
			// Actual failure shape from affected browser DB: one closing completion,
			// no blocks, no answer or thinking bytes, sequence 1.
			const scope = {
				version: 1,
				turnId: "failed-turn",
				segmentId: "failed-turn",
				attemptId: "failed-turn:terminal",
				stepId: "failed-turn:terminal:0",
				phase: "closing",
			} as const;
			const event = {
				...scope,
				sequence: 1,
				type: "completion",
				completion: {
					version: 1,
					turnId: scope.turnId,
					segmentId: scope.segmentId,
					phase: "closing",
					outcome: "failed",
					stopCause: "transport_error",
					workingStopCause: "transport_error",
					closingAttempted: true,
				},
			} as const;
			const base: NormalChatOutputMessage = {
				id: "saved-empty-failed",
				role: "assistant",
				timestamp: 1,
				content: "",
			};
			let message: NormalChatOutputMessage = {
				...base,
				normalChatOutput: { version: 1, events: [event] },
			};
			if (mode !== "reload") {
				const accumulator = createNormalChatOutputAccumulator();
				accumulator.apply(event);
				const live = applyNormalChatOutputView(
					[
						{
							...base,
							id: "placeholder",
							isStreaming: true,
							isThinkingStreaming: true,
						},
					],
					"placeholder",
					accumulator.getProjection(),
				);
				[message] = finalizeStreamingMessageList(live, {
					placeholderId: "placeholder",
					clientUserMessageId: null,
					metadata: { assistantMessageId: base.id, finalContent: "" },
				});
			}
			expect(normalChatOutputView(message)?.completion).toEqual(
				event.completion,
			);
			expect(message.isStreaming).toBeFalsy();
			expect(message.isThinkingStreaming).toBeFalsy();
			const { container } = render(MessageBubble, { message });
			const body = screen.getByTestId("assistant-message");
			expect(body).toHaveAttribute("data-message-id", base.id);
			const messageFrame = body.parentElement;
			if (!messageFrame) throw new Error("Missing message frame");
			expect(
				within(messageFrame).getByTestId("normal-chat-output-status"),
			).toHaveTextContent("Reply failed");
			expect(container.querySelector(".thinking-block")).toBeNull();
			expect(message.content).toBe("");
		},
	);

	it.each(
		(["en", "hu"] as const).flatMap((language) =>
			[false, true].map((wasStopped) => ({ language, wasStopped })),
		),
	)(
		"shows separate finalization warning and effective Copy status, $language stopped=$wasStopped",
		async ({ language, wasStopped }) => {
			const previousLanguage = get(uiLanguage);
			uiLanguage.set(language);
			try {
				const writeText = vi.fn().mockResolvedValue(undefined);
				Object.defineProperty(navigator, "clipboard", {
					configurable: true,
					value: { writeText },
				});
				const scope = {
					version: 1,
					turnId: "t",
					segmentId: "s",
					attemptId: "a",
					stepId: "c",
					phase: "closing",
				} as const;
				const message: NormalChatOutputMessage = {
					id: "saved-finalization",
					role: "assistant",
					timestamp: 1,
					content: "Canonical answer",
					wasStopped,
					normalChatFinalization: {
						version: 1,
						status: "failed",
						cause: "file_association_failed",
						wasStopped,
					},
					normalChatOutput: {
						version: 1,
						events: [
							{
								...scope,
								sequence: 1,
								type: "completion",
								completion: {
									version: 1,
									turnId: "t",
									segmentId: "s",
									phase: "closing",
									outcome: wasStopped ? "stopped" : "answered",
									stopCause: wasStopped ? "user_stop" : "natural_stop",
									workingStopCause: "tool_budget",
									closingAttempted: true,
								},
							},
						],
					},
				};
				render(MessageBubble, { message });
				expect(
					screen.getByTestId(
						wasStopped ? "stopped-early-chip" : "normal-chat-output-status",
					),
				).toHaveTextContent(
					chatDict[language][
						wasStopped ? "chat.stoppedEarly" : "chat.output.failed"
					],
				);
				expect(
					screen.getByTestId("normal-chat-finalization-warning"),
				).toHaveTextContent(
					chatDict[language]["chat.output.fileAssociationFailed"],
				);
				await fireEvent.click(
					screen.getByRole("button", {
						name: chatDict[language]["messageBubble.copyMessage"],
					}),
				);
				expect(writeText).toHaveBeenCalledWith("Canonical answer");
			} finally {
				uiLanguage.set(previousLanguage);
			}
		},
	);

	it("copies canonical saved content while retaining escaped interrupted activity", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText },
		});
		const scope = {
			version: 1,
			turnId: "t",
			segmentId: "s",
			attemptId: "a",
			stepId: "w",
			phase: "working",
		} as const;
		const message: NormalChatOutputMessage = {
			id: "saved-output",
			role: "assistant",
			timestamp: 1,
			content: "## Result [fixed]",
			normalChatOutput: {
				version: 1,
				events: [
					{
						...scope,
						sequence: 0,
						type: "block_start",
						blockId: "b",
						nativeId: "1",
						kind: "text",
						role: "activity",
					},
					{
						...scope,
						sequence: 1,
						type: "block_delta",
						blockId: "b",
						text: "Let me check. <img src=x>",
					},
					{
						...scope,
						sequence: 2,
						type: "completion",
						completion: {
							version: 1,
							turnId: "t",
							segmentId: "s",
							phase: "working",
							outcome: "incomplete",
							stopCause: "stream_end",
							workingStopCause: "stream_end",
							closingAttempted: false,
						},
					},
				],
			},
		};
		const { container } = render(MessageBubble, { message });
		expect(screen.getByTestId("normal-chat-output-status")).toHaveTextContent(
			"Answer incomplete",
		);
		await fireEvent.click(
			screen.getByRole("button", { name: /Previous activity/ }),
		);
		expect(screen.getByTestId("normal-chat-commentary")).toHaveTextContent(
			"Let me check. <img src=x>",
		);
		expect(container.querySelector("img[src=x]")).toBeNull();
		await fireEvent.click(screen.getByRole("button", { name: "Copy message" }));
		expect(writeText).toHaveBeenCalledWith("## Result [fixed]");
	});

	it("hides working Skill Control syntax while Copy keeps only the canonical answer", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText },
		});
		const control =
			'<skill_control_v1>{"version":1,"operations":[{"operationId":"working-draft","kind":"skill_draft","draft":{"id":"digest","displayName":"Digest","instructions":"Summarize the notes."}}]}</skill_control_v1>';
		const message: NormalChatOutputMessage = {
			id: "working-control",
			role: "assistant",
			timestamp: 1,
			content: "Canonical answer",
			normalChatOutputView: {
				answer: "Canonical answer",
				completion: {
					version: 1,
					turnId: "t",
					segmentId: "s",
					phase: "working",
					outcome: "incomplete",
					stopCause: "stream_end",
					workingStopCause: "stream_end",
					closingAttempted: false,
				},
				blocks: [],
				activity: [
					{
						version: 1,
						turnId: "t",
						segmentId: "s",
						attemptId: "a",
						stepId: "w",
						phase: "working",
						blockId: "b",
						nativeId: "n",
						kind: "text",
						role: "activity",
						text: `Ordinary commentary ${control}`,
						ended: true,
					},
				],
			},
		};
		render(MessageBubble, { message });
		await fireEvent.click(
			screen.getByRole("button", { name: /Previous activity/ }),
		);
		expect
			.soft(screen.getByTestId("normal-chat-commentary").textContent?.trim())
			.toBe("Ordinary commentary");
		await fireEvent.click(screen.getByRole("button", { name: "Copy message" }));
		expect(writeText).toHaveBeenCalledWith("Canonical answer");
	});

	it.each(["live", "reload", "completed"] as const)(
		"Copy preserves canonical closing status: %s",
		async (mode) => {
			const writeText = vi.fn().mockResolvedValue(undefined);
			Object.defineProperty(navigator, "clipboard", {
				configurable: true,
				value: { writeText },
			});
			const completion = {
				version: 1,
				turnId: "t",
				segmentId: "s",
				phase: "closing",
				outcome: mode === "completed" ? "answered" : "incomplete",
				stopCause: "length",
				workingStopCause: "tool_budget",
				closingAttempted: true,
			} as const;
			const message: NormalChatOutputMessage = {
				id: "closing-copy",
				role: "assistant",
				timestamp: 1,
				content: "  Partial [fixed]\n",
				...(mode === "reload"
					? {
							normalChatOutput: {
								version: 1,
								events: [
									{
										version: 1,
										turnId: "t",
										segmentId: "s",
										attemptId: "a",
										stepId: "c",
										phase: "closing",
										sequence: 0,
										type: "completion",
										completion,
									},
								],
							},
						}
					: {
							normalChatOutputView: {
								answer: "RAW",
								activity: [],
								blocks: [],
								completion,
							},
						}),
			};
			render(MessageBubble, { message });
			if (mode !== "completed")
				expect(
					screen.getByTestId("normal-chat-output-status"),
				).toHaveTextContent(chatDict.en["chat.output.incomplete"]);
			await fireEvent.click(
				screen.getByRole("button", { name: "Copy message" }),
			);
			expect(writeText).toHaveBeenCalledWith(message.content);
		},
	);

	it("hides working prose while an explicit closing answer streams", async () => {
		const message: NormalChatOutputMessage = {
			id: "closing",
			role: "assistant",
			timestamp: 1,
			content: "Closing partial",
			isStreaming: true,
			normalChatOutputView: {
				answer: "Closing partial",
				blocks: [],
				activity: [
					{
						version: 1,
						turnId: "t",
						segmentId: "s",
						attemptId: "a",
						stepId: "w",
						phase: "working",
						blockId: "b",
						nativeId: "n",
						kind: "text",
						role: "activity",
						text: "Earlier work",
						ended: true,
					},
				],
			},
		};
		render(MessageBubble, { message });
		expect(screen.queryByTestId("normal-chat-commentary")).toBeNull();
		await waitFor(() =>
			expect(screen.getByText("Closing partial")).toBeInTheDocument(),
		);
	});

	it("streams provisional deltas in the answer area and withdraws them on a tool call", async () => {
		const output = createNormalChatOutputAccumulator();
		const scope = {
			version: 1,
			turnId: "t",
			segmentId: "s",
			attemptId: "a",
			stepId: "w",
			phase: "working",
		} as const;
		output.apply({
			...scope,
			sequence: 0,
			type: "block_start",
			blockId: "b",
			nativeId: "1",
			kind: "text",
			role: "provisional",
		});
		output.apply({
			...scope,
			sequence: 1,
			type: "block_delta",
			blockId: "b",
			text: "First",
		});
		let list: ChatMessage[] = [
			{
				id: "live-output",
				role: "assistant",
				timestamp: 1,
				content: "",
				isStreaming: true,
			},
		];
		list = applyNormalChatOutputView(
			list,
			"live-output",
			output.getProjection(),
		);
		const { rerender } = render(MessageBubble, { message: list[0] });
		expect(screen.queryByTestId("normal-chat-commentary")).toBeNull();
		await waitFor(() => expect(screen.getByText("First")).toBeInTheDocument());
		output.apply({
			...scope,
			sequence: 2,
			type: "block_delta",
			blockId: "b",
			text: " next",
		});
		list = applyNormalChatOutputView(
			list,
			"live-output",
			output.getProjection(),
		);
		await rerender({ message: list[0] });
		expect(screen.queryByTestId("normal-chat-commentary")).toBeNull();
		expect(list[0].content).toBe("");
		await waitFor(() =>
			expect(screen.getByText("First next")).toBeInTheDocument(),
		);
		output.apply({
			...scope,
			sequence: 3,
			type: "step_settled",
			role: "activity",
			finishReason: null,
		});
		list = applyNormalChatOutputView(
			list,
			"live-output",
			output.getProjection(),
		);
		await rerender({ message: list[0] });
		expect(screen.queryByText("First next")).toBeNull();
		expect(screen.queryByTestId("normal-chat-commentary")).toBeNull();
		expect(list[0].content).toBe("");
	});

	it("keeps the words before a refused card in the answer area while the next step thinks", async () => {
		// The engine holds a step whose only call was an ask card (chat-turn/AGENTS.md,
		// The Pause): its words stay provisional, and the fixed card's step thinks first
		// (the measured retry). Words written before a card never leave the reply.
		const output = createNormalChatOutputAccumulator();
		const step = (stepId: string) =>
			({
				version: 1,
				turnId: "t",
				segmentId: "s",
				attemptId: "a",
				stepId,
				phase: "working",
			}) as const;
		const intro = "The biggest fork is the day itself.";
		for (const event of [
			{
				...step("a:0"),
				sequence: 0,
				type: "block_start",
				blockId: "w",
				nativeId: "0",
				kind: "text",
				role: "provisional",
			},
			{
				...step("a:0"),
				sequence: 1,
				type: "block_delta",
				blockId: "w",
				text: intro,
			},
			{
				...step("a:0"),
				sequence: 2,
				type: "step_end",
				finishReason: "tool-calls",
				toolAttempted: true,
			},
			{
				...step("a:1"),
				sequence: 3,
				type: "block_start",
				blockId: "r",
				nativeId: "0",
				kind: "reasoning",
				role: "activity",
			},
			{
				...step("a:1"),
				sequence: 4,
				type: "block_delta",
				blockId: "r",
				text: "Mark exactly one option recommended.",
			},
		] as const)
			output.apply(event);
		let list: ChatMessage[] = applyNormalChatOutputView(
			[
				{
					id: "live-output",
					role: "assistant",
					timestamp: 1,
					content: "",
					isStreaming: true,
				},
			],
			"live-output",
			output.getProjection(),
		);
		const { container, rerender } = render(MessageBubble, {
			message: list[0],
		});
		// The streaming renderer wraps new words one by one, so read the answer area.
		const answerArea = () =>
			container.querySelector(".prose-container")?.textContent ?? "";
		await waitFor(() => expect(answerArea()).toContain(intro));
		// The pause settles them as the answer: still there, now the reply's own.
		output.apply({
			...step("a:0"),
			sequence: 5,
			type: "step_settled",
			role: "answer",
			finishReason: "tool-calls",
		});
		list = applyNormalChatOutputView(
			list,
			"live-output",
			output.getProjection(),
		);
		await rerender({ message: list[0] });
		expect(list[0].content).toBe(intro);
		await waitFor(() => expect(answerArea()).toContain(intro));
	});

	// A browser that only polls (the connection dropped, replay was unavailable and
	// the server answered with a pending observation) reads no frames of the reply.
	// The step it last saw may have called a tool since, which would have withdrawn
	// its text, so that preview must not stand in the answer area. Text already
	// committed as the answer stays, the reply stays live, and a preview that
	// arrives live is drawn again (review 2, finding 2.5).
	describe("while the browser only polls the turn", () => {
		const scope = {
			version: 1,
			turnId: "t",
			segmentId: "s",
			attemptId: "a",
			stepId: "a:0",
			phase: "working",
		} as const;

		function streamingRow(
			output: ReturnType<typeof createNormalChatOutputAccumulator>,
			extra: Partial<ChatMessage>,
		): ChatMessage {
			return applyNormalChatOutputView(
				[
					{
						id: "polled",
						role: "assistant",
						timestamp: 1,
						content: "",
						isStreaming: true,
						...extra,
					},
				],
				"polled",
				output.getProjection(),
			)[0];
		}

		it("does not draw the pre-disconnect preview as the answer, and draws a preview that arrives live again", async () => {
			const output = createNormalChatOutputAccumulator();
			output.apply({
				...scope,
				sequence: 1,
				type: "block_start",
				blockId: "b",
				nativeId: "b",
				kind: "text",
				role: "provisional",
			});
			output.apply({
				...scope,
				sequence: 2,
				type: "block_delta",
				blockId: "b",
				text: "Let me search the web for that.",
			});
			const polling = streamingRow(output, { runtimePhase: "polling" });
			const { rerender } = render(MessageBubble, { message: polling });
			// The reply is still live, so the bubble still says it is being worked on.
			await waitFor(() =>
				expect(screen.getByText("Preparing response...")).toBeInTheDocument(),
			);
			expect(screen.queryByText("Let me search the web for that.")).toBeNull();
			expect(
				document.querySelector(".prose-container")?.textContent ?? "",
			).not.toContain("Let me search the web for that.");
			// Live frames resume: the preview is the display of the step being written again.
			await rerender({ message: { ...polling, runtimePhase: "generating" } });
			await waitFor(() =>
				expect(
					screen.getByText("Let me search the web for that."),
				).toBeInTheDocument(),
			);
			expect(screen.queryByText("Preparing response...")).toBeNull();
		});

		it("keeps the text already committed as the answer and withholds only the preview", async () => {
			const output = createNormalChatOutputAccumulator();
			output.apply({
				...scope,
				sequence: 1,
				type: "block_start",
				blockId: "first",
				nativeId: "first",
				kind: "text",
				role: "provisional",
			});
			output.apply({
				...scope,
				sequence: 2,
				type: "block_delta",
				blockId: "first",
				text: "Committed answer.",
			});
			output.apply({
				...scope,
				sequence: 3,
				type: "step_settled",
				role: "answer",
				finishReason: "stop",
			});
			const next = { ...scope, stepId: "a:1" };
			output.apply({
				...next,
				sequence: 4,
				type: "block_start",
				blockId: "second",
				nativeId: "second",
				kind: "text",
				role: "provisional",
			});
			output.apply({
				...next,
				sequence: 5,
				type: "block_delta",
				blockId: "second",
				text: " Stale preview.",
			});
			const polling = streamingRow(output, { runtimePhase: "polling" });
			expect(polling.content).toBe("Committed answer.");
			const { rerender } = render(MessageBubble, { message: polling });
			await waitFor(() =>
				expect(
					document.querySelector(".prose-container")?.textContent?.trim(),
				).toBe("Committed answer."),
			);
			await rerender({ message: { ...polling, runtimePhase: "generating" } });
			await waitFor(() =>
				expect(
					document.querySelector(".prose-container")?.textContent?.trim(),
				).toBe("Committed answer. Stale preview."),
			);
		});
	});

	it.each(["answered", "stopped"] as const)(
		"settles a live provisional preview without duplication or promotion: %s",
		async (outcome) => {
			const output = createNormalChatOutputAccumulator();
			const scope = {
				version: 1,
				turnId: "t",
				segmentId: "s",
				attemptId: "a",
				stepId: "w",
				phase: "working",
			} as const;
			output.apply({
				...scope,
				sequence: 0,
				type: "block_start",
				blockId: "b",
				nativeId: "b",
				kind: "text",
				role: "provisional",
			});
			output.apply({
				...scope,
				sequence: 1,
				type: "block_delta",
				blockId: "b",
				text: "Previewed answer",
			});
			let list: ChatMessage[] = [
				{
					id: "preview",
					role: "assistant",
					timestamp: 1,
					content: "",
					isStreaming: true,
				},
			];
			list = applyNormalChatOutputView(list, "preview", output.getProjection());
			const { rerender } = render(MessageBubble, { message: list[0] });
			await waitFor(() =>
				expect(screen.getByText("Previewed answer")).toBeInTheDocument(),
			);
			output.apply({
				...scope,
				sequence: 2,
				type: "step_settled",
				role: outcome === "answered" ? "answer" : "activity",
				finishReason: outcome === "answered" ? "stop" : null,
			});
			list = applyNormalChatOutputView(list, "preview", output.getProjection());
			await rerender({
				message: {
					...list[0],
					isStreaming: false,
					wasStopped: outcome === "stopped",
				},
			});
			if (outcome === "answered") {
				await waitFor(() =>
					expect(
						document.querySelector(".prose-container")?.textContent?.trim(),
					).toBe("Previewed answer"),
				);
				expect(list[0].content).toBe("Previewed answer");
			} else {
				expect(screen.queryByText("Previewed answer")).toBeNull();
				expect(list[0].content).toBe("");
				expect(normalChatOutputView(list[0])?.activity[0].text).toBe(
					"Previewed answer",
				);
			}
		},
	);

	it("shows a lightweight preparation status for an empty streaming assistant response", () => {
		const message: ChatMessage = {
			id: "assistant-preparing",
			renderKey: "assistant-preparing",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
		};

		render(MessageBubble, { message });

		expect(screen.getByText("Preparing response...")).toBeInTheDocument();
	});

	it("shows a localized context preparation label without exposing activity diagnostics", () => {
		const message: ChatMessage = {
			id: "assistant-context-preparing",
			renderKey: "assistant-context-preparing",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.DEPTH_SELECTED,
					kind: "depth",
					status: "done",
					detail: "maximum",
				},
				{
					id: RESPONSE_ACTIVITY_IDS.CONTEXT_PREPARING,
					kind: "context",
					status: "running",
					label: "Internal context builder",
					detail: "server_phase=context_prepare; provider=fallback",
					occurredAt: 123,
				},
			],
		};

		const { container } = render(MessageBubble, { message });

		expect(screen.getByText("Preparing context...")).toBeInTheDocument();
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();
		expect(
			screen.queryByText("Internal context builder"),
		).not.toBeInTheDocument();
		expect(container).not.toHaveTextContent(
			RESPONSE_ACTIVITY_IDS.CONTEXT_PREPARING,
		);
		expect(container).not.toHaveTextContent("server_phase=context_prepare");
		expect(container).not.toHaveTextContent("provider=fallback");
		expect(container).not.toHaveTextContent("123");
	});

	it("renders transient tool progress activity as separate live lines", () => {
		const message: ChatMessage = {
			id: "assistant-tool-progress",
			renderKey: "assistant-tool-progress",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: "tool-progress:1",
					kind: "tool",
					status: "running",
					label: "Let me run more targeted searches now.",
				},
				{
					id: "tool-progress:2",
					kind: "tool",
					status: "running",
					label: "Let me try a couple more targeted fetches.",
				},
			],
		};

		render(MessageBubble, { message });

		const stack = screen.getByTestId("tool-progress-stack");
		expect(
			within(stack).getByText("Let me run more targeted searches now."),
		).toBeInTheDocument();
		expect(
			within(stack).getByText("Let me try a couple more targeted fetches."),
		).toBeInTheDocument();
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();
	});

	it("maps sanitized context preparation classes to localized placeholder text", () => {
		const message: ChatMessage = {
			id: "assistant-context-class",
			renderKey: "assistant-context-class",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.CONTEXT_PREPARING,
					kind: "context",
					status: "running",
					contextPreparationClass: "context-retrieval",
					label: "Raw retrieval label",
					detail: "stageId=constructed_context",
				},
			],
		};

		const { container } = render(MessageBubble, { message });

		expect(screen.getByText("Retrieving context...")).toBeInTheDocument();
		expect(screen.queryByText("Preparing context...")).not.toBeInTheDocument();
		expect(screen.queryByText("Raw retrieval label")).not.toBeInTheDocument();
		expect(container).not.toHaveTextContent("constructed_context");
	});

	it("falls back for unknown context preparation classes without rendering diagnostics", () => {
		const message: ChatMessage = {
			id: "assistant-context-unknown-class",
			renderKey: "assistant-context-unknown-class",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.CONTEXT_PREPARING,
					kind: "context",
					status: "running",
					contextPreparationClass: "prompt_budget",
					label: "Budget prompt label",
					detail: "raw_stage=prompt_budget",
				} as unknown as NonNullable<ChatMessage["responseActivity"]>[number],
			],
		};

		const { container } = render(MessageBubble, { message });

		expect(screen.getByText("Preparing context...")).toBeInTheDocument();
		expect(screen.queryByText("Budget prompt label")).not.toBeInTheDocument();
		expect(container).not.toHaveTextContent("prompt_budget");
	});

	it("shows a localized drafting label for the latest known early activity", () => {
		const message: ChatMessage = {
			id: "assistant-drafting",
			renderKey: "assistant-drafting",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.CONTEXT_PREPARING,
					kind: "context",
					status: "done",
					label: "Context ready",
					detail: "context_ready_ms=42",
				},
				{
					id: RESPONSE_ACTIVITY_IDS.DRAFTING_ANSWER,
					kind: "drafting",
					status: "running",
					label: "Internal drafting phase",
					detail: "first_token_wait_ms=250",
				},
			],
		};

		const { container } = render(MessageBubble, { message });

		expect(screen.getByText("Drafting response...")).toBeInTheDocument();
		expect(screen.queryByText("Preparing context...")).not.toBeInTheDocument();
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();
		expect(container).not.toHaveTextContent("Internal drafting phase");
		expect(container).not.toHaveTextContent("first_token_wait_ms=250");
	});

	// P2 (ADR-0056) — instant turn acknowledgment.
	it("renders the acknowledgment through the localized with-topic template, filling the verbatim topic", () => {
		const message: ChatMessage = {
			id: "assistant-ack-topic",
			renderKey: "assistant-ack-topic",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.CONTEXT_PREPARING,
					kind: "context",
					status: "running",
				},
				{
					id: RESPONSE_ACTIVITY_IDS.TURN_ACKNOWLEDGED,
					kind: "acknowledgment",
					status: "running",
					detail: "research",
					label: "the weather in Paris",
				},
			],
		};

		render(MessageBubble, { message });

		expect(
			screen.getByText("Looking into the weather in Paris..."),
		).toBeInTheDocument();
		expect(screen.queryByText("Preparing context...")).not.toBeInTheDocument();
	});

	it("falls back to the topic-less template when the topic was dropped (honesty rule)", () => {
		const message: ChatMessage = {
			id: "assistant-ack-no-topic",
			renderKey: "assistant-ack-no-topic",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.TURN_ACKNOWLEDGED,
					kind: "acknowledgment",
					status: "running",
					detail: "code",
					// No `label` — the server dropped a non-verbatim topic.
				},
			],
		};

		render(MessageBubble, { message });

		expect(screen.getByText("Working through it...")).toBeInTheDocument();
	});

	it("ignores an acknowledgment carrying a class outside the closed enum and falls back silently", () => {
		const message: ChatMessage = {
			id: "assistant-ack-invalid-class",
			renderKey: "assistant-ack-invalid-class",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.TURN_ACKNOWLEDGED,
					kind: "acknowledgment",
					status: "running",
					detail: "shopping",
					label: "shoes",
				} as unknown as NonNullable<ChatMessage["responseActivity"]>[number],
			],
		};

		render(MessageBubble, { message });

		// No known class → no known label → the generic fallback, exactly as
		// if the acknowledgment had never fired.
		expect(screen.getByText("Preparing response...")).toBeInTheDocument();
		expect(screen.queryByText("shoes")).not.toBeInTheDocument();
	});

	it("supersedes the acknowledgment once real progress (drafting) is emitted, without any extra bookkeeping", () => {
		const message: ChatMessage = {
			id: "assistant-ack-superseded",
			renderKey: "assistant-ack-superseded",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			responseActivity: [
				{
					id: RESPONSE_ACTIVITY_IDS.TURN_ACKNOWLEDGED,
					kind: "acknowledgment",
					status: "running",
					detail: "write",
					label: "a poem about autumn",
				},
				{
					id: RESPONSE_ACTIVITY_IDS.DRAFTING_ANSWER,
					kind: "drafting",
					status: "running",
				},
			],
		};

		render(MessageBubble, { message });

		expect(screen.getByText("Drafting response...")).toBeInTheDocument();
		expect(
			screen.queryByText("Drafting a poem about autumn..."),
		).not.toBeInTheDocument();
	});

	it("includes the Hungarian acknowledgment translations", () => {
		expect(
			chatDict.hu["chat.responseActivity.acknowledgment.researchTopic"],
		).toBe("Utánanézek: {topic}...");
		expect(chatDict.hu["chat.responseActivity.acknowledgment.chat"]).toBe(
			"Átgondolom...",
		);
	});

	// The line that says Alfy is looking at the pictures of the message
	// (vision/AGENTS.md). The server sends it once, with how many pictures the
	// model was sent, just before the model call; the stream orchestrator then
	// marks the context ready and drafting a moment later. It is a status line
	// like the others: below the text, only while the reply streams, and gone
	// the moment words or thoughts arrive (nothing is inserted above prose).
	describe("while Alfy looks at the pictures of the message", () => {
		afterEach(() => {
			uiLanguage.set("en");
		});

		function lookingMessage(
			count: number | undefined,
			over: Partial<ChatMessage> = {},
			entryOver: Partial<
				NonNullable<ChatMessage["responseActivity"]>[number]
			> = {},
		): ChatMessage {
			return {
				id: "assistant-looking",
				renderKey: "assistant-looking",
				role: "assistant",
				content: "",
				timestamp: Date.now(),
				isStreaming: true,
				isThinkingStreaming: false,
				// In the order the browser holds them for a streamed turn with
				// pictures: the context-preparing entry keeps its first place
				// (entries are merged by id), and the viewing entry is followed at
				// once by context-ready and drafting-answer.
				responseActivity: [
					{
						id: RESPONSE_ACTIVITY_IDS.CONTEXT_PREPARING,
						kind: "context",
						status: "done",
						contextPreparationClass: "budgeting",
					},
					{
						id: RESPONSE_ACTIVITY_IDS.DEPTH_SELECTED,
						kind: "depth",
						status: "done",
						detail: "standard",
					},
					{
						id: RESPONSE_ACTIVITY_IDS.VIEWING_IMAGES,
						kind: "viewing_images",
						status: "running",
						...(count === undefined ? {} : { count }),
						...entryOver,
					},
					{
						id: RESPONSE_ACTIVITY_IDS.CONTEXT_READY,
						kind: "context",
						status: "done",
					},
					{
						id: RESPONSE_ACTIVITY_IDS.DRAFTING_ANSWER,
						kind: "drafting",
						status: "running",
					},
				],
				...over,
			};
		}

		it("says it is looking at the image, and keeps saying it over the drafting line that follows", () => {
			render(MessageBubble, { message: lookingMessage(1) });

			expect(screen.getByText("Looking at the image…")).toBeInTheDocument();
			expect(
				screen.queryByText("Drafting response..."),
			).not.toBeInTheDocument();
			expect(
				screen.queryByText("Preparing response..."),
			).not.toBeInTheDocument();
		});

		it("says how many images when there are several", () => {
			render(MessageBubble, { message: lookingMessage(2) });

			expect(screen.getByText("Looking at 2 images…")).toBeInTheDocument();
			expect(
				screen.queryByText("Drafting response..."),
			).not.toBeInTheDocument();
		});

		it("says it in Hungarian for a reader of Hungarian: one picture without a number, several with the number first and no article", () => {
			uiLanguage.set("hu");
			const { unmount } = render(MessageBubble, { message: lookingMessage(1) });
			expect(screen.getByText("Megnézem a képet…")).toBeInTheDocument();
			unmount();

			// An article before a numeral follows how the number is spoken ("a 2",
			// "az 5"), so no single article is right for every count: the line has
			// none. Every count the model can be sent (at most 8) reads the same way.
			for (const count of [2, 3, 4, 5, 6, 7, 8]) {
				const { unmount: unmountCount } = render(MessageBubble, {
					message: lookingMessage(count),
				});
				expect(
					screen.getByText(`${count} képet nézek meg…`),
					String(count),
				).toBeInTheDocument();
				expect(screen.queryByText(/^Megnézem/), String(count)).toBeNull();
				unmountCount();
			}
		});

		it("follows a change of the interface language while it is on screen", async () => {
			uiLanguage.set("en");
			render(MessageBubble, { message: lookingMessage(2) });
			expect(screen.getByText("Looking at 2 images…")).toBeInTheDocument();

			uiLanguage.set("hu");

			expect(await screen.findByText("2 képet nézek meg…")).toBeInTheDocument();
			expect(
				screen.queryByText("Looking at 2 images…"),
			).not.toBeInTheDocument();
		});

		it("is not pushed aside by an acknowledgment that arrives after it", () => {
			const message = lookingMessage(2);
			message.responseActivity = [
				...(message.responseActivity ?? []),
				{
					id: RESPONSE_ACTIVITY_IDS.TURN_ACKNOWLEDGED,
					kind: "acknowledgment",
					status: "running",
					detail: "analyze",
					label: "the receipt",
				},
			];

			render(MessageBubble, { message });

			expect(screen.getByText("Looking at 2 images…")).toBeInTheDocument();
			expect(
				screen.queryByText("Taking a closer look at the receipt..."),
			).not.toBeInTheDocument();
		});

		it("goes the moment the first words of the answer arrive", () => {
			render(MessageBubble, {
				message: lookingMessage(2, { content: "It is a" }),
			});

			expect(screen.queryByText(/Looking at/)).not.toBeInTheDocument();
		});

		it("goes the moment the first thoughts arrive", () => {
			render(MessageBubble, {
				message: lookingMessage(2, {
					thinking: "Let me look at the receipt.",
					isThinkingStreaming: true,
				}),
			});

			expect(screen.queryByText(/Looking at/)).not.toBeInTheDocument();
		});

		it("is shown only while the reply streams", async () => {
			// A turn that is over and never said a word (stopped, say): the status
			// line is not drawn at all, and the entries it was built from are not
			// read once the turn is done.
			const { container } = render(MessageBubble, {
				message: lookingMessage(2, { isStreaming: false }),
			});

			expect(screen.queryByText(/Looking at/)).not.toBeInTheDocument();
			expect(
				screen.queryByText("Drafting response..."),
			).not.toBeInTheDocument();
			expect(container.querySelector(".preparing-status")).toBeNull();
		});

		it("is not part of a finished answer either", async () => {
			render(MessageBubble, {
				message: lookingMessage(2, {
					content: "A receipt for 42 euros.",
					isStreaming: false,
				}),
			});

			// The answer is drawn (the markdown renders a moment later) without it.
			expect(
				await screen.findByText("A receipt for 42 euros."),
			).toBeInTheDocument();
			expect(screen.queryByText(/Looking at/)).not.toBeInTheDocument();
		});

		it("is not drawn for the person's own message", () => {
			render(MessageBubble, {
				message: lookingMessage(2, { role: "user", content: "What is this?" }),
			});

			expect(screen.queryByText(/Looking at/)).not.toBeInTheDocument();
		});

		it("falls back to the drafting line for a count it cannot say", () => {
			for (const count of [undefined, 0, -2, 1.5, Number.NaN]) {
				cleanup();
				render(MessageBubble, { message: lookingMessage(count) });

				expect(
					screen.getByText("Drafting response..."),
					String(count),
				).toBeInTheDocument();
				expect(screen.queryByText(/Looking at/), String(count)).toBeNull();
			}
		});

		it("says nothing the entry carries besides the count", () => {
			const { container } = render(MessageBubble, {
				message: lookingMessage(
					1,
					{},
					{ label: "bank-statement.jpg", detail: "a receipt for 42 euros" },
				),
			});

			expect(screen.getByText("Looking at the image…")).toBeInTheDocument();
			expect(container).not.toHaveTextContent("bank-statement.jpg");
			expect(container).not.toHaveTextContent("42 euros");
		});
	});

	it("shows a localized finalizing label for a finalizing assistant response", () => {
		const message: ChatMessage = {
			id: "assistant-finalizing",
			renderKey: "assistant-finalizing",
			role: "assistant",
			content: "Final answer.",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			runtimePhase: "finalizing",
		};

		render(MessageBubble, { message });

		expect(screen.getByText("Finalizing response...")).toBeInTheDocument();
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();
		expect(screen.queryByText("Drafting response...")).not.toBeInTheDocument();
	});

	// The server is being updated and the turn waits for it (ADR-0054): one quiet
	// line says so, in place of "Preparing response...", and beside any text the
	// bubble already holds (a reply the update cut off).
	describe("while the turn waits for a server update", () => {
		const waiting = (content: string): ChatMessage => ({
			id: "assistant-awaiting-update",
			renderKey: "assistant-awaiting-update",
			role: "assistant",
			content,
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			runtimePhase: "awaiting_update",
		});

		afterEach(() => {
			uiLanguage.set("en");
		});

		it("says so in one polite status line, and not that a response is being prepared", () => {
			const { container } = render(MessageBubble, { message: waiting("") });

			const line = screen.getByTestId("awaiting-update-status");
			expect(line).toHaveTextContent(
				"AlfyAI is being updated. Waiting for it to come back…",
			);
			expect(line).toHaveAttribute("aria-live", "polite");
			// The same quiet look as the other status lines.
			expect(line).toHaveClass("preparing-status");
			expect(container.querySelectorAll(".preparing-status")).toHaveLength(1);
			expect(
				screen.queryByText("Preparing response..."),
			).not.toBeInTheDocument();
		});

		it("says it beside text the bubble already holds", async () => {
			render(MessageBubble, { message: waiting("Half an answer") });

			expect(await screen.findByText("Half an answer")).toBeInTheDocument();
			expect(screen.getByTestId("awaiting-update-status")).toBeInTheDocument();
		});

		it("says it in Hungarian for a Hungarian reader", () => {
			uiLanguage.set("hu");

			render(MessageBubble, { message: waiting("") });

			expect(screen.getByTestId("awaiting-update-status")).toHaveTextContent(
				"Az AlfyAI frissül. Várunk, amíg újra elérhető…",
			);
		});

		it("is gone when the turn goes on: the preparing line comes back", () => {
			const { rerender } = render(MessageBubble, { message: waiting("") });
			expect(screen.getByTestId("awaiting-update-status")).toBeInTheDocument();

			rerender({ message: { ...waiting(""), runtimePhase: "preparing" } });

			expect(
				screen.queryByTestId("awaiting-update-status"),
			).not.toBeInTheDocument();
			expect(screen.getByText("Preparing response...")).toBeInTheDocument();
		});
	});

	it("keeps completed assistant messages without a runtime phase compatible", () => {
		const message: ChatMessage = {
			id: "assistant-complete",
			role: "assistant",
			content: "Done.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
		};

		render(MessageBubble, { message });

		expect(
			screen.queryByText("Finalizing response..."),
		).not.toBeInTheDocument();
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();
	});

	it("includes the Hungarian finalizing status translation", () => {
		expect(chatDict.hu["chat.responseActivity.finalizing"]).toBe(
			"Válasz véglegesítése...",
		);
	});

	it("includes localized context preparation class labels", () => {
		expect(
			chatDict.en["chat.responseActivity.contextPreparation.retrieval"],
		).toBe("Retrieving context...");
		expect(
			chatDict.hu["chat.responseActivity.contextPreparation.retrieval"],
		).toBe("Kontextus lekérése...");
	});

	it("defers the pending Evidence loading row until the assistant response is complete", async () => {
		const message: ChatMessage = {
			id: "assistant-evidence-pending",
			renderKey: "assistant-evidence-pending",
			role: "assistant",
			content: "Streaming answer.",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			evidencePending: true,
		};

		const { rerender } = render(MessageBubble, { message });

		expect(screen.queryByText("Evidence is loading…")).not.toBeInTheDocument();

		await rerender({
			message: {
				...message,
				isStreaming: false,
				isThinkingStreaming: true,
			},
		});
		expect(screen.queryByText("Evidence is loading…")).not.toBeInTheDocument();

		await rerender({
			message: {
				...message,
				isStreaming: false,
				isThinkingStreaming: false,
			},
		});
		expect(screen.getByText("Evidence is loading…")).toBeInTheDocument();
	});

	// Task 17 (rehearsal P5): a reply that made a picture showed "Evidence is
	// loading…" under its card. Its picture is on the card; the server lists
	// sources for it only when it drew on some, and they arrive with the poll.
	it("does not show pending Evidence loading on a reply that made a picture", () => {
		const message: ChatMessage = {
			id: "assistant-picture",
			renderKey: "assistant-picture",
			role: "assistant",
			content: "Here is the room with the new sofa.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			evidencePending: true,
			thinkingSegments: [
				{
					type: "tool_call",
					callId: "call-pic",
					name: "make_image",
					input: { prompt: "a sofa in the room", title: "Room" },
					status: "done",
					metadata: {
						ok: true,
						imageStatus: "succeeded",
						imageCardId: "card-1",
						imageTitle: "Room",
					},
				},
			],
		} as ChatMessage;

		render(MessageBubble, { message, conversationId: "conv-1" });

		expect(screen.queryByText("Evidence is loading…")).not.toBeInTheDocument();
	});

	it("does not show pending Evidence loading on Atlas messages", () => {
		const message: ChatMessage = {
			id: "assistant-atlas",
			renderKey: "assistant-atlas",
			role: "assistant",
			content: "Atlas is queued.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			evidencePending: true,
		};

		render(MessageBubble, {
			message,
			atlasJobs: [buildAtlasJob()],
		});

		expect(screen.queryByText("Evidence is loading…")).not.toBeInTheDocument();
		expect(screen.getByTestId("atlas-activity-row")).toBeInTheDocument();
	});

	// The redesign's explicit requirement: an Atlas turn is a normal assistant
	// message with a report attached. Its executive summary renders as prose, and
	// the action row + follow-up chips are no longer suppressed.
	it("renders the assistant summary, action row and follow-up chips on an Atlas message", async () => {
		const message: ChatMessage = {
			id: "assistant-atlas",
			renderKey: "assistant-atlas",
			role: "assistant",
			content: "Ireland's grid is decarbonising fast.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			followUps: ["Compare with the Netherlands?"],
		};

		const { container } = render(MessageBubble, {
			message,
			isLast: true,
			atlasJobs: [
				buildAtlasJob({
					status: "succeeded",
					stage: "render",
					completedAt: 2,
				}),
			],
		});

		expect(
			await screen.findByText("Ireland's grid is decarbonising fast."),
		).toBeInTheDocument();
		expect(container.querySelector(".copy-action-row")).not.toBeNull();
		expect(
			screen.getByRole("button", {
				name: chatDict.en["messageBubble.followUpAriaLabel"].replace(
					"{question}",
					"Compare with the Netherlands?",
				),
			}),
		).toBeInTheDocument();
	});

	it("shows the Atlas card without kickoff text when the linked Atlas job succeeded", async () => {
		const message: ChatMessage = {
			id: "assistant-atlas",
			renderKey: "assistant-atlas",
			role: "assistant",
			content: atlasKickoffText,
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
		};

		render(MessageBubble, {
			message,
			atlasJobs: [
				buildAtlasJob({
					status: "succeeded",
					stage: "render",
					progress: {
						percent: 100,
						stage: "render",
						details: { queries: [] },
					},
					completedAt: 2,
				}),
			],
		});

		expect(await screen.findByTestId("atlas-activity-row")).toBeInTheDocument();
		expect(screen.queryByText("Report is ready")).not.toBeInTheDocument();
	});

	it("shows the Atlas card without kickoff text while the linked Atlas job is still running", async () => {
		const message: ChatMessage = {
			id: "assistant-atlas",
			renderKey: "assistant-atlas",
			role: "assistant",
			content: atlasKickoffText,
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
		};

		render(MessageBubble, {
			message,
			atlasJobs: [buildAtlasJob({ status: "running" })],
		});

		expect(await screen.findByTestId("atlas-activity-row")).toBeInTheDocument();
		expect(screen.queryByText("Report is ready")).not.toBeInTheDocument();
	});

	it("removes the preparation status once assistant output surfaces", async () => {
		const baseMessage: ChatMessage = {
			id: "assistant-preparing",
			renderKey: "assistant-preparing",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
		};
		const fileProductionJob: FileProductionJob = {
			id: "job-1",
			conversationId: "conv-1",
			assistantMessageId: "assistant-preparing",
			title: "Draft report",
			status: "queued",
			stage: null,
			createdAt: Date.now(),
			updatedAt: Date.now(),
			files: [],
			warnings: [],
			dismissed: false,
			error: null,
			sourceMode: null,
		};

		const { rerender } = render(MessageBubble, { message: baseMessage });

		expect(screen.getByText("Preparing response...")).toBeInTheDocument();

		await rerender({ message: { ...baseMessage, content: "First token" } });
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();

		await rerender({
			message: { ...baseMessage, thinking: "Checking context" },
		});
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();

		await rerender({
			message: {
				...baseMessage,
				thinkingSegments: [
					{
						type: "tool_call",
						name: "web_search",
						input: {},
						status: "running",
					},
				],
			},
		});
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();

		await rerender({
			message: {
				...baseMessage,
				skillDrafts: [
					{
						id: "draft-1",
						status: "proposed",
						displayName: "Meeting critic",
						description: "Review meeting notes for weak follow-ups.",
						instructions: "Find missing owners.",
						activationExamples: [],
						durationPolicy: "next_message",
						questionPolicy: "none",
						notesPolicy: "none",
						sourceScope: "selected_sources_only",
					},
				],
			},
		});
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();

		await rerender({
			message: baseMessage,
			conversationId: "conv-1",
			fileProductionJobs: [fileProductionJob],
		});
		expect(screen.queryByText("Preparing response...")).not.toBeInTheDocument();
	});

	it("renders only a compact Max reasoning depth marker above the thinking disclosure", async () => {
		const activityRows = Array.from({ length: 12 }, (_, index) => ({
			id: `activity-${index}`,
			kind: "context" as const,
			status: index === 11 ? ("running" as const) : ("done" as const),
			detail: `Context item ${index}`,
		}));
		const message: ChatMessage = {
			id: "assistant-activity",
			renderKey: "assistant-activity",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			thinking: "Checking the retrieved context.",
			isThinkingStreaming: true,
			responseActivity: [
				{
					id: "depth-selected",
					kind: "depth",
					status: "done",
					detail: "maximum",
				},
				...activityRows,
				{
					id: "source-1",
					kind: "source",
					status: "done",
					title: "SvelteKit Docs",
					url: "https://svelte.dev/docs/kit",
					sourceType: "web",
				},
				{
					id: "drafting-answer",
					kind: "drafting",
					status: "running",
				},
			],
		};

		const { container, rerender } = render(MessageBubble, { message });
		const indicator = screen.getByTestId("reasoning-depth-indicator");
		const thinkingBlock = container.querySelector(".thinking-block");

		expect(indicator).toHaveTextContent("Max reasoning depth");
		expect(thinkingBlock).toBeInTheDocument();
		expect(
			indicator.compareDocumentPosition(thinkingBlock as Element) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			screen.queryByTestId("response-activity-timeline"),
		).not.toBeInTheDocument();
		expect(
			screen.queryByText("Reasoning depth selected"),
		).not.toBeInTheDocument();
		expect(screen.queryByText("Drafting answer")).not.toBeInTheDocument();
		expect(screen.queryByText("SvelteKit Docs")).not.toBeInTheDocument();
		for (let index = 0; index < 12; index += 1) {
			expect(
				screen.queryByText(`Context item ${index}`),
			).not.toBeInTheDocument();
		}

		await rerender({
			message: {
				...message,
				isStreaming: false,
				isThinkingStreaming: false,
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "maximum",
					fallback: false,
				},
			},
		});
		expect(screen.getByText("Max reasoning depth")).toBeInTheDocument();
	});

	it("shows the compact depth marker for Extended but not Standard or Off", async () => {
		const message: ChatMessage = {
			id: "assistant-depth-marker",
			renderKey: "assistant-depth-marker",
			role: "assistant",
			content: "Detailed answer.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			thinking: "Reasoned carefully.",
			depthMetadata: {
				requested: "thorough",
				appliedProfile: "extended",
				fallback: false,
			},
		};

		const { rerender } = render(MessageBubble, { message });

		expect(screen.getByText("Extended reasoning depth")).toBeInTheDocument();

		await rerender({
			message: {
				...message,
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "standard",
					fallback: false,
				},
			},
		});
		expect(
			screen.queryByTestId("reasoning-depth-indicator"),
		).not.toBeInTheDocument();

		await rerender({
			message: {
				...message,
				depthMetadata: {
					requested: "quick",
					appliedProfile: "off",
					fallback: false,
				},
			},
		});
		expect(
			screen.queryByTestId("reasoning-depth-indicator"),
		).not.toBeInTheDocument();
	});

	it("marks completed tool-only thinking surfaces as Thought instead of active Thinking", () => {
		const message: ChatMessage = {
			id: "assistant-completed-tool-only",
			renderKey: "assistant-completed-tool-only",
			role: "assistant",
			content: "Done.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			depthMetadata: {
				requested: "quick",
				appliedProfile: "off",
				fallback: false,
			},
			thinkingSegments: [
				{
					type: "tool_call",
					name: "research_web",
					input: { query: "ignored provider thinking" },
					status: "done",
					outputSummary: "Reviewed 2 sources",
				},
			],
		};

		render(MessageBubble, { message });

		expect(screen.getByRole("button", { name: /Thought/ })).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Thinking" }),
		).not.toBeInTheDocument();
	});

	// A reply that ended with a step still marked running (the server never closed
	// it) reads that step as a quiet stop. Whose stop it was comes from the message
	// itself: `wasStopped` is the person's Stop, and a reply an update or a crash cut
	// off has no such mark, so nothing is said about a Stop nobody pressed.
	describe("a step the finished reply left running", () => {
		afterEach(() => {
			uiLanguage.set("en");
		});

		function savedWithRunningStep(
			over: Partial<ChatMessage>,
			segment: NonNullable<ChatMessage["thinkingSegments"]>[number],
		): ChatMessage {
			return {
				id: "assistant-left-running",
				renderKey: "assistant-left-running",
				role: "assistant",
				content: "Here is what I had so far.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				thinkingSegments: [segment],
				...over,
			};
		}
		const search = {
			type: "tool_call" as const,
			callId: "call-left-running",
			name: "research_web",
			input: { query: "cork weather" },
			status: "running" as const,
		};

		it.each([
			["en", true, "You stopped this before it finished."],
			["en", false, "This step didn't finish before the reply ended."],
			["hu", true, "Ezt leállítottad, mielőtt befejeződött."],
			[
				"hu",
				false,
				"Ez a lépés nem fejeződött be, mielőtt a válasz véget ért.",
			],
		] as const)(
			"in %s, with wasStopped %s, says its own sentence",
			async (language, wasStopped, sentence) => {
				uiLanguage.set(language);
				const { container } = render(MessageBubble, {
					message: savedWithRunningStep(
						wasStopped ? { wasStopped: true } : {},
						search,
					),
				});

				await fireEvent.click(
					screen.getByRole("button", {
						name: language === "hu" ? /gondolkodott/i : /Thought/,
					}),
				);
				const row = container.querySelector(
					'.interleaved-rail [data-testid="tool-activity-row"]',
				);
				expect(row?.getAttribute("data-status")).toBe("skipped");
				await fireEvent.click(row as HTMLElement);
				expect(
					container.querySelector('[data-testid="tool-activity-reason"]'),
				).toHaveTextContent(sentence);
			},
		);

		it("says the same under the prose, for a step that made or changed an item", async () => {
			for (const [wasStopped, sentence] of [
				[true, "You stopped this before it finished."],
				[false, "This step didn't finish before the reply ended."],
			] as const) {
				const { container, unmount } = render(MessageBubble, {
					message: savedWithRunningStep(
						wasStopped ? { wasStopped: true } : {},
						{
							type: "tool_call",
							callId: "call-left-running-edit",
							name: "edit_artifact",
							input: { artifactId: "0d394ede-c37a-4238-9059-77d01300da4e" },
							status: "running",
						},
					),
				});

				const made = container.querySelector(
					'[data-testid="message-deliverables"]',
				);
				expect(made).not.toBeNull();
				const row = made?.querySelector('[data-testid="tool-activity-row"]');
				expect(row?.getAttribute("data-status")).toBe("skipped");
				await fireEvent.click(row as HTMLElement);
				expect(
					made?.querySelector('[data-testid="tool-activity-reason"]'),
				).toHaveTextContent(sentence);
				unmount();
			}
		});

		it("keeps the step running while the reply still streams, whatever wasStopped says", () => {
			const { container } = render(MessageBubble, {
				message: savedWithRunningStep(
					{ isStreaming: true, wasStopped: true },
					search,
				),
			});

			const row = container.querySelector('[data-testid="tool-activity-row"]');
			expect(row?.getAttribute("data-status")).toBe("running");
		});
	});

	it("does not show a thinking surface for Off turns unless thinking or tool segments actually arrived", () => {
		const message: ChatMessage = {
			id: "assistant-off-no-thinking",
			renderKey: "assistant-off-no-thinking",
			role: "assistant",
			content: "Answer without provider reasoning.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			depthMetadata: {
				requested: "quick",
				appliedProfile: "off",
				fallback: false,
			},
		};

		render(MessageBubble, { message });

		expect(
			screen.queryByRole("button", { name: /Thinking|Thought/ }),
		).not.toBeInTheDocument();
	});

	// P1 (ADR-0056) — the deterministic reasoning-phase spine's primary
	// acceptance test: `standard` depth is the common case with no thought-step
	// status segments and there are no tool calls either, so nothing but the
	// raw reasoning trace itself fills the gap. The rail must still never be an
	// empty surface, and must not fall back to a counting timer. No model
	// call anywhere in this test — real reasoning text is simulated directly
	// as message state.
	it("keeps the reasoning rail non-empty at standard depth with no tool calls", () => {
		const message: ChatMessage = {
			id: "assistant-standard-spine",
			renderKey: "assistant-standard-spine",
			role: "assistant",
			content: "",
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: true,
			thinking: "Considering the request in detail.",
			depthMetadata: {
				requested: "thorough",
				appliedProfile: "standard",
				fallback: false,
			},
			// No thinkingSegments and no responseActivity entries at all — the
			// exact "standard, no tools" shape.
		};

		render(MessageBubble, { message });

		const header = screen.getByRole("button", { name: /Thinking/ });
		expect(header).toBeInTheDocument();
		expect(header.textContent?.trim().length ?? 0).toBeGreaterThan(0);
		// Never the old counting-stopwatch shape ("12s · Thinking...").
		expect(header.textContent ?? "").not.toMatch(/\d/);
	});

	// P3c (ADR-0056) — the classified thought-step rail, threaded from
	// message.responseActivity (live) / message.thoughtSteps (completed)
	// through MessageBubble into ThinkingBlock's props. ThinkingBlock.test.ts
	// covers the label composition, interleaving, honesty filtering, and the
	// jump-anchor exhaustively over plain props; these tests only prove the
	// threading itself works end to end.
	describe("P3c classified thought-step rail (ADR-0056)", () => {
		it("shows the current classified step's label in the live header via a live thought_step response-activity entry", () => {
			const message: ChatMessage = {
				id: "assistant-thought-step-live",
				renderKey: "assistant-thought-step-live",
				role: "assistant",
				content: "",
				timestamp: Date.now(),
				isStreaming: true,
				isThinkingStreaming: true,
				thinking: "Considering the request in detail.",
				responseActivity: [
					{
						id: "thought-step:step-1",
						kind: "thought_step",
						status: "running",
						detail: "weighing-options",
					},
				],
			};

			render(MessageBubble, { message });

			expect(screen.getByText("Weighing the options...")).toBeInTheDocument();
		});

		it("ignores a thought_step activity carrying a class outside the closed enum and falls back to the spine label (honesty)", () => {
			const message: ChatMessage = {
				id: "assistant-thought-step-invalid",
				renderKey: "assistant-thought-step-invalid",
				role: "assistant",
				content: "",
				timestamp: Date.now(),
				isStreaming: true,
				isThinkingStreaming: true,
				thinking: "Considering the request in detail.",
				responseActivity: [
					{
						id: "thought-step:step-1",
						kind: "thought_step",
						status: "running",
						detail: "shopping",
					} as unknown as NonNullable<ChatMessage["responseActivity"]>[number],
				],
			};

			render(MessageBubble, { message });

			expect(screen.getByText("Thinking...")).toBeInTheDocument();
			expect(screen.queryByText(/shopping/i)).not.toBeInTheDocument();
		});

		it("threads the persisted thoughtSteps rail into the completed, expandable Thought disclosure", async () => {
			const thinking = "First I read the request. Then I weighed the options.";
			const step: InterimThoughtStep = {
				id: "step-1",
				source: "classified",
				activityClass: "weighing-options",
				impliesExternalAction: false,
				anchor: { start: thinking.indexOf("Then"), end: thinking.length },
			};
			const message: ChatMessage = {
				id: "assistant-thought-step-completed",
				renderKey: "assistant-thought-step-completed",
				role: "assistant",
				content: "Final answer.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				thinking,
				thinkingSegments: [{ type: "text", content: thinking }],
				thoughtSteps: [step],
			};

			render(MessageBubble, { message });

			await fireEvent.click(screen.getByRole("button", { name: /Thought/ }));

			expect(screen.getByText("Weighing the options...")).toBeInTheDocument();
		});
	});

	it("copies assistant content without Thought text", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText },
		});
		const message: ChatMessage = {
			id: "assistant-copy",
			renderKey: "assistant-copy",
			role: "assistant",
			content: "<thinking>Inline hidden thought.</thinking>Visible answer.",
			thinking: "Persisted Thought trace.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
		};

		render(MessageBubble, { message });

		await fireEvent.click(screen.getByRole("button", { name: "Copy message" }));

		expect(writeText).toHaveBeenCalledWith("Visible answer.");
	});

	it("shows a success toast when the copy succeeds", async () => {
		const writeText = vi.fn().mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText },
		});
		const message: ChatMessage = {
			id: "assistant-copy-success",
			renderKey: "assistant-copy-success",
			role: "assistant",
			content: "Visible answer.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
		};

		render(MessageBubble, { message });

		await fireEvent.click(screen.getByRole("button", { name: "Copy message" }));

		const entries = get(toasts);
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			type: "success",
			message: chatDict.en["messageBubble.copySuccess"],
		});
	});

	it("shows a failure toast instead of silently swallowing a clipboard error (B3)", async () => {
		const writeText = vi.fn().mockRejectedValue(new Error("clipboard denied"));
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: { writeText },
		});
		const message: ChatMessage = {
			id: "assistant-copy-error",
			renderKey: "assistant-copy-error",
			role: "assistant",
			content: "Visible answer.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
		};

		render(MessageBubble, { message });

		await fireEvent.click(screen.getByRole("button", { name: "Copy message" }));

		const entries = get(toasts);
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			type: "error",
			message: chatDict.en["messageBubble.copyError"],
		});
	});

	it("renders plain URLs in sent user messages as highlighted links", () => {
		const message: ChatMessage = {
			id: "user-link-message",
			renderKey: "user-link-message",
			role: "user",
			content: "Read https://example.com/report and www.example.org.",
			timestamp: Date.now(),
		};

		render(MessageBubble, { message });

		const secureLink = screen.getByRole("link", {
			name: "https://example.com/report",
		});
		expect(secureLink).toHaveAttribute("href", "https://example.com/report");
		expect(secureLink).toHaveAttribute("target", "_blank");
		expect(secureLink.getAttribute("rel")).toContain("noopener");
		expect(secureLink.getAttribute("rel")).toContain("noreferrer");

		const bareLink = screen.getByRole("link", { name: "www.example.org" });
		expect(bareLink).toHaveAttribute("href", "https://www.example.org");
		expect(screen.getByTestId("user-message")).toHaveTextContent(
			"Read https://example.com/report and www.example.org.",
		);
	});

	it("opens attached artifacts through the shared document workspace callback", async () => {
		const onOpenDocument = vi.fn<(document: DocumentWorkspaceItem) => void>();
		const timestamp = Date.now();
		const message: ChatMessage = {
			id: "user-message-1",
			renderKey: "user-message-1",
			role: "user",
			content: "Please refine this attachment.",
			timestamp,
			attachments: [
				{
					id: "artifact-123",
					type: "source_document",
					name: "brief.docx",
					mimeType:
						"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
					sizeBytes: 1024,
					artifactId: "artifact-123",
					conversationId: "conv-1",
					createdAt: timestamp,
				},
			],
			isStreaming: false,
			isThinkingStreaming: false,
		};

		render(MessageBubble, {
			message,
			conversationId: "conv-1",
			onOpenDocument,
		});

		// Chips redesign: the user bubble's attachment is the same 22px pill
		// the composer drew, minus its ×. It stays clickable and still opens
		// the document workspace.
		await fireEvent.click(
			screen.getByRole("button", { name: "Open brief.docx" }),
		);

		expect(onOpenDocument).toHaveBeenCalledWith({
			id: "artifact:artifact-123",
			source: "knowledge_artifact",
			filename: "brief.docx",
			title: "brief.docx",
			mimeType:
				"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
			artifactId: "artifact-123",
			conversationId: "conv-1",
		});
	});

	it("renders assistant Skill Draft Cards from message metadata", async () => {
		const onSaveSkillDraft = vi.fn();
		const onDismissSkillDraft = vi.fn();
		const message: ChatMessage = {
			id: "assistant-1",
			renderKey: "assistant-1",
			role: "assistant",
			content: "I can make that reusable.",
			timestamp: Date.now(),
			skillDrafts: [
				{
					id: "draft-1",
					status: "proposed",
					displayName: "Meeting critic",
					description: "Review meeting notes for weak follow-ups.",
					instructions: "Find missing owners.",
					activationExamples: [],
					durationPolicy: "next_message",
					questionPolicy: "none",
					notesPolicy: "none",
					sourceScope: "selected_sources_only",
				},
			],
		};

		render(MessageBubble, {
			message,
			onSaveSkillDraft,
			onDismissSkillDraft,
		});

		expect(
			screen.getByRole("article", { name: "Skill draft: Meeting critic" }),
		).toBeInTheDocument();
		await fireEvent.click(
			screen.getByRole("button", { name: "Save private skill" }),
		);
		await fireEvent.click(
			screen.getByRole("button", { name: "Dismiss draft" }),
		);

		expect(onSaveSkillDraft).toHaveBeenCalledWith({
			messageId: "assistant-1",
			draftId: "draft-1",
		});
		expect(onDismissSkillDraft).toHaveBeenCalledWith({
			messageId: "assistant-1",
			draftId: "draft-1",
		});
	});

	it("renders assistant Skill Draft action state beside the affected draft", () => {
		const message: ChatMessage = {
			id: "assistant-1",
			renderKey: "assistant-1",
			role: "assistant",
			content: "I can make that reusable.",
			timestamp: Date.now(),
			skillDrafts: [
				{
					id: "draft-1",
					status: "proposed",
					displayName: "Meeting critic",
					description: "Review meeting notes for weak follow-ups.",
					instructions: "Find missing owners.",
					activationExamples: [],
					durationPolicy: "next_message",
					questionPolicy: "none",
					notesPolicy: "none",
					sourceScope: "selected_sources_only",
				},
			],
		};

		render(MessageBubble, {
			message,
			skillDraftActionState: {
				"assistant-1:draft-1": {
					busy: true,
					error: "Failed to save skill draft.",
				},
			},
		});

		expect(screen.getByRole("alert")).toHaveTextContent(
			"Failed to save skill draft.",
		);
		expect(
			screen.getByRole("button", { name: "Save private skill" }),
		).toBeDisabled();
	});

	it("renders a pending write attached to this message as an inline WriteConfirmCard and wires Confirm/Cancel by id", async () => {
		// MessageBubble renders whatever `pendingWrites` it's handed — the
		// assistantMessageId match against the surrounding message list
		// happens one level up, in MessageArea's getPendingWritesForMessage
		// (mirrors getFileProductionJobsForMessage; see MessageArea.test.ts).
		const onConfirmWrite = vi.fn();
		const onCancelWrite = vi.fn();
		const message: ChatMessage = {
			id: "assistant-1",
			renderKey: "assistant-1",
			role: "assistant",
			content: "I've prepared the file.",
			timestamp: Date.now(),
		};

		render(MessageBubble, {
			message,
			pendingWrites: [
				{
					id: "pw-1",
					conversationId: "conv-1",
					assistantMessageId: "assistant-1",
					status: "pending",
					provider: "nextcloud",
					createdAt: 1,
					preview: {
						title: "Save note.txt to /AlfyAI",
						detail: "files.put — /AlfyAI/note.txt",
						reversible: true,
						destructive: false,
						withinAllowlist: true,
						warnings: [],
					},
				},
			],
			onConfirmWrite,
			onCancelWrite,
		});

		expect(
			screen.getByRole("article", {
				name: "Needs your OK: Save note.txt to /AlfyAI",
			}),
		).toBeInTheDocument();

		await fireEvent.click(
			screen.getByRole("button", {
				name: "Confirm: Save note.txt to /AlfyAI",
			}),
		);
		await fireEvent.click(
			screen.getByRole("button", {
				name: "Cancel: Save note.txt to /AlfyAI",
			}),
		);
		expect(onConfirmWrite).toHaveBeenCalledWith("pw-1");
		expect(onCancelWrite).toHaveBeenCalledWith("pw-1");
	});

	it("renders a pending write's busy/error action state keyed by write id", () => {
		const message: ChatMessage = {
			id: "assistant-1",
			renderKey: "assistant-1",
			role: "assistant",
			content: "I've prepared the file.",
			timestamp: Date.now(),
		};

		render(MessageBubble, {
			message,
			pendingWrites: [
				{
					id: "pw-1",
					conversationId: "conv-1",
					assistantMessageId: "assistant-1",
					status: "pending",
					provider: "nextcloud",
					createdAt: 1,
					preview: {
						title: "Save note.txt to /AlfyAI",
						detail: "files.put — /AlfyAI/note.txt",
						reversible: true,
						destructive: false,
						withinAllowlist: true,
						warnings: [],
					},
				},
			],
			writeActionState: {
				"pw-1": { busy: true, error: "Failed to confirm the write." },
			},
		});

		expect(screen.getByRole("alert")).toHaveTextContent(
			"Failed to confirm the write.",
		);
		expect(
			screen.getByRole("button", {
				name: "Working…: Save note.txt to /AlfyAI",
			}),
		).toBeDisabled();
	});

	it("renders a pending write already fetched as executed/cancelled in its terminal state (reload-durable)", () => {
		const message: ChatMessage = {
			id: "assistant-1",
			renderKey: "assistant-1",
			role: "assistant",
			content: "I've prepared the file.",
			timestamp: Date.now(),
		};

		render(MessageBubble, {
			message,
			pendingWrites: [
				{
					id: "pw-1",
					conversationId: "conv-1",
					assistantMessageId: "assistant-1",
					status: "executed",
					provider: "nextcloud",
					createdAt: 1,
					etag: '"e1"',
					preview: {
						title: "Save note.txt to /AlfyAI",
						detail: "files.put — /AlfyAI/note.txt",
						reversible: true,
						destructive: false,
						withinAllowlist: true,
						warnings: [],
					},
				},
			],
		});

		expect(screen.getByText("Save note.txt to /AlfyAI")).toBeInTheDocument();
		expect(screen.getByTestId("write-confirm-settled")).toHaveAttribute(
			"data-status",
			"executed",
		);
		expect(
			screen.queryByRole("button", { name: /Confirm|Cancel/ }),
		).not.toBeInTheDocument();
	});

	it("asks the markdown renderer for compact source-link chips on assistant messages", async () => {
		const message: ChatMessage = {
			id: "assistant-link-1",
			renderKey: "assistant-link-1",
			role: "assistant",
			content: "Claim backed by [Example Source](https://example.com/report).",
			timestamp: Date.now(),
		};

		render(MessageBubble, { message });

		await waitFor(() => {
			expect(renderMarkdown).toHaveBeenCalledWith(
				message.content,
				false,
				expect.objectContaining({ compactExternalLinks: true }),
			);
		});
	});

	it("shows compact message info through cost without click-only expansion", () => {
		const message: ChatMessage = {
			id: "assistant-audit-simple",
			renderKey: "assistant-audit-simple",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
			modelDisplayName: "Model 1",
			providerDisplayName: "Local Provider",
			responseTokenCount: 128,
			thinkingTokenCount: 12,
			totalTokenCount: 128,
			generationDurationMs: 1450,
			costUsd: 0.00042,
			depthMetadata: {
				requested: "thorough",
				appliedProfile: "maximum",
				fallback: false,
			},
		};

		render(MessageBubble, { message });

		const detailsButton = screen.getByRole("button", { name: "Info" });
		expect(detailsButton).not.toHaveAttribute("aria-expanded");

		const tooltip = screen.getByRole("region", { name: "Info" });
		expect(within(tooltip).getByText("Provider")).toBeInTheDocument();
		expect(within(tooltip).getByText("Local Provider")).toBeInTheDocument();
		expect(within(tooltip).getByText("Model")).toBeInTheDocument();
		expect(within(tooltip).getByText("Model 1")).toBeInTheDocument();
		expect(within(tooltip).getByText("Reasoning depth")).toBeInTheDocument();
		// New metadata shows the toggle value directly, regardless of the
		// (now unreachable but still-defined) applied profile underneath.
		expect(within(tooltip).getByText("Thorough")).toBeInTheDocument();
		expect(within(tooltip).getByText("Response time")).toBeInTheDocument();
		expect(within(tooltip).getByText("1.4s")).toBeInTheDocument();
		expect(within(tooltip).getByText("Thinking tokens")).toBeInTheDocument();
		expect(within(tooltip).getByText("12")).toBeInTheDocument();
		expect(within(tooltip).getByText("Response tokens")).toBeInTheDocument();
		expect(within(tooltip).getAllByText("128")).not.toHaveLength(0);
		expect(within(tooltip).getByText("Cost")).toBeInTheDocument();
		expect(within(tooltip).getByText("$0.000420")).toBeInTheDocument();
	});

	it("omits secondary audit details from the info tooltip", () => {
		const message: ChatMessage = {
			id: "assistant-audit-secondary-details",
			renderKey: "assistant-audit-secondary-details",
			role: "assistant",
			content: "Answer with extra audit metadata.",
			timestamp: Date.now(),
			responseTokenCount: 88,
			totalTokenCount: 88,
			// A message persisted before ADR-0061 (the thinking-toggle
			// redesign) still carries the legacy "max" ladder value under
			// `requested` — this field isn't re-validated against the current
			// ReasoningDepth type at read time, so the cast below stands in
			// for that on-disk reality. The badge must still show the old
			// applied-profile name ("Maximum"), not crash or show garbage.
			depthMetadata: {
				requested: "max" as never,
				appliedProfile: "maximum",
				fallback: false,
				fallbackReason: "invalid_classifier_response",
				classifierSource: "deterministic_bypass",
				constraintNote: "explicit_max",
				appliedEffort: {
					dimensions: [
						"provider_reasoning",
						"output_room",
						"context_room",
						"grounding_guidance",
						"tool_steps",
						"source_budget",
					],
					tools: {
						maxToolSteps: 7,
						maxWebSources: 12,
						sourceExpansion: true,
					},
				},
			},
			evidenceSummary: {
				structuredWebSearch: true,
				groups: [
					{
						sourceType: "web",
						label: "Web Search",
						reranked: true,
						items: [
							{
								id: "source-1",
								title: "Official source",
								sourceType: "web",
								status: "selected",
								url: "https://example.com/source",
							},
						],
					},
				],
			},
			webCitationAudit: {
				status: "passed",
				retrievedSourceCount: 1,
				citedUrlCount: 1,
				supportedCitationCount: 1,
				unsupportedCitationCount: 0,
				citations: [],
			},
			thinkingSegments: [
				{ type: "text", content: "SECRET_THOUGHT_TRACE" },
				{
					type: "tool_call",
					name: "research_web",
					input: { query: "docs" },
					status: "done",
					outputSummary: "2 sources reviewed",
				},
			],
		};

		render(MessageBubble, { message });

		const tooltip = screen.getByRole("region", { name: "Info" });
		expect(within(tooltip).getByText("Reasoning depth")).toBeInTheDocument();
		// Legacy requested value ("max") + legacy applied profile
		// ("maximum") — the badge falls back to the old profile name.
		expect(within(tooltip).getByText("Maximum")).toBeInTheDocument();
		expect(within(tooltip).getByText("Response tokens")).toBeInTheDocument();
		expect(within(tooltip).queryByText("Classifier")).not.toBeInTheDocument();
		expect(
			within(tooltip).queryByText("Applied effort"),
		).not.toBeInTheDocument();
		expect(within(tooltip).queryByText("Max turns")).not.toBeInTheDocument();
		expect(within(tooltip).queryByText("Sources")).not.toBeInTheDocument();
		expect(
			within(tooltip).queryByText("Citation audit"),
		).not.toBeInTheDocument();
		expect(within(tooltip).queryByText("Tool calls")).not.toBeInTheDocument();
		expect(within(tooltip).queryByText("Web search")).not.toBeInTheDocument();
		expect(
			within(tooltip).queryByText("2 sources reviewed"),
		).not.toBeInTheDocument();
		expect(
			within(tooltip).queryByText("SECRET_THOUGHT_TRACE"),
		).not.toBeInTheDocument();
	});

	// ADR-0061 — a message persisted before the thinking-toggle redesign can
	// still carry the now-retired Normal Chat Deliberation Passes fields
	// (passIndex/passTotal/passKind on a status thinking segment) and/or the
	// retired Depth Clarification Gate's fields (clarification/outcome on
	// depthMetadata) in its stored JSON. Neither is re-validated against the
	// current types at read time — these extra/unknown fields must simply be
	// ignored, never crash the render or produce a broken-looking bubble.
	it("tolerates legacy deliberation-pass and depth-clarification fields on persisted messages without crashing", async () => {
		const message: ChatMessage = {
			id: "assistant-legacy-metadata",
			renderKey: "assistant-legacy-metadata",
			role: "assistant",
			content: "Answer from before ADR-0061 retired deliberation passes.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			depthMetadata: {
				requested: "max" as never,
				appliedProfile: "maximum",
				fallback: false,
				// Legacy Depth Clarification Gate fields, retired by ADR-0061.
				clarification: { status: "resolved" },
				outcome: "answered",
			} as never,
			thinkingSegments: [
				{
					type: "status",
					id: "deliberation-pass-1",
					label: "Reviewed context and sources",
					status: "done",
					// Legacy Normal Chat Deliberation Passes fields, retired by
					// ADR-0061.
					passIndex: 1,
					passTotal: 6,
					passKind: "context_source_gap_review",
				} as never,
			],
		};

		expect(() => render(MessageBubble, { message })).not.toThrow();
		const thoughtButton = screen.getByRole("button", { name: /Thought/ });
		expect(thoughtButton).toBeInTheDocument();
		await fireEvent.click(thoughtButton);
		expect(
			screen.getByText("Reviewed context and sources"),
		).toBeInTheDocument();
	});

	it("shows the fork action only for completed persisted assistant messages", async () => {
		const onFork = vi.fn();
		const assistantMessage: ChatMessage = {
			id: "assistant-1",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
		};

		const { rerender } = render(MessageBubble, {
			message: assistantMessage,
			onFork,
		});

		await fireEvent.click(
			screen.getByRole("button", { name: "Fork from here" }),
		);
		expect(onFork).toHaveBeenCalledWith({ messageId: "assistant-1" });

		await rerender({
			message: {
				...assistantMessage,
				renderKey: undefined,
			},
			onFork,
		});
		expect(
			screen.getByRole("button", { name: "Fork from here" }),
		).toBeInTheDocument();

		await rerender({
			message: {
				...assistantMessage,
				renderKey: "client-only-stopped",
				id: "client-only-stopped",
				wasStopped: true,
			},
			onFork,
		});
		expect(
			screen.queryByRole("button", { name: "Fork from here" }),
		).not.toBeInTheDocument();

		await rerender({
			message: {
				...assistantMessage,
				id: "persisted-stopped",
				renderKey: "client-placeholder",
				wasStopped: true,
			},
			onFork,
		});
		expect(
			screen.queryByRole("button", { name: "Fork from here" }),
		).not.toBeInTheDocument();

		await rerender({
			message: {
				...assistantMessage,
				id: "streaming-assistant",
				isStreaming: true,
			},
			onFork,
		});
		expect(
			screen.queryByRole("button", { name: "Fork from here" }),
		).not.toBeInTheDocument();

		await rerender({
			message: {
				...assistantMessage,
				content: "   ",
			},
			onFork,
		});
		expect(
			screen.queryByRole("button", { name: "Fork from here" }),
		).not.toBeInTheDocument();
	});

	// "Open as document" (Feature 2 · Artifacts, Slice 1, spec §2.1): every
	// finished, non-empty assistant text answer offers it; a tool-only or
	// empty answer, or one still in flight, does not (T5.1).
	describe("Open as document", () => {
		const openAsDocumentLabel = chatDict.en["chat.artifacts.keepAsDocument"];

		it("appears on a completed text answer and calls onKeepAsDocument with the message id", async () => {
			const onKeepAsDocument = vi.fn().mockResolvedValue(undefined);
			const message: ChatMessage = {
				id: "assistant-keep-1",
				role: "assistant",
				content: "Here is the plan.",
				timestamp: Date.now(),
			};

			render(MessageBubble, { message, onKeepAsDocument });

			await fireEvent.click(
				screen.getByRole("button", { name: openAsDocumentLabel }),
			);
			expect(onKeepAsDocument).toHaveBeenCalledWith({
				messageId: "assistant-keep-1",
			});
		});

		it("does not appear without a handler, on a user message, or on an empty/tool-only/streaming answer", async () => {
			const onKeepAsDocument = vi.fn();
			const base: ChatMessage = {
				id: "assistant-keep-2",
				role: "assistant",
				content: "Here is the plan.",
				timestamp: Date.now(),
			};

			const { rerender } = render(MessageBubble, { message: base });
			expect(
				screen.queryByRole("button", { name: openAsDocumentLabel }),
			).not.toBeInTheDocument();

			await rerender({
				message: { ...base, role: "user" },
				onKeepAsDocument,
			});
			expect(
				screen.queryByRole("button", { name: openAsDocumentLabel }),
			).not.toBeInTheDocument();

			await rerender({
				message: { ...base, content: "" },
				onKeepAsDocument,
			});
			expect(
				screen.queryByRole("button", { name: openAsDocumentLabel }),
			).not.toBeInTheDocument();

			await rerender({
				message: { ...base, content: "   " },
				onKeepAsDocument,
			});
			expect(
				screen.queryByRole("button", { name: openAsDocumentLabel }),
			).not.toBeInTheDocument();

			await rerender({
				message: { ...base, isStreaming: true },
				onKeepAsDocument,
			});
			expect(
				screen.queryByRole("button", { name: openAsDocumentLabel }),
			).not.toBeInTheDocument();

			await rerender({
				message: { ...base, id: "client-only", renderKey: "client-only" },
				onKeepAsDocument,
			});
			expect(
				screen.queryByRole("button", { name: openAsDocumentLabel }),
			).not.toBeInTheDocument();
		});

		it("shows a busy label while the create-or-open call is in flight and disables the button", async () => {
			let resolveKeep: (() => void) | undefined;
			const onKeepAsDocument = vi.fn(
				() =>
					new Promise<void>((resolve) => {
						resolveKeep = resolve;
					}),
			);
			const message: ChatMessage = {
				id: "assistant-keep-3",
				role: "assistant",
				content: "Here is the plan.",
				timestamp: Date.now(),
			};

			render(MessageBubble, { message, onKeepAsDocument });
			const button = screen.getByRole("button", { name: openAsDocumentLabel });
			await fireEvent.click(button);

			await waitFor(() => {
				expect(
					screen.getByRole("button", {
						name: chatDict.en["chat.artifacts.keepAsDocumentBusy"],
					}),
				).toBeDisabled();
			});

			resolveKeep?.();
			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: openAsDocumentLabel }),
				).not.toBeDisabled();
			});
		});

		// The security review's L5: a double click must not ask twice. (Two tabs
		// are the server's to answer: it hands the second press the same Document.)
		it("asks once for a double press: the second press is not sent while the first runs", async () => {
			let resolveKeep: (() => void) | undefined;
			const onKeepAsDocument = vi.fn(
				() =>
					new Promise<void>((resolve) => {
						resolveKeep = resolve;
					}),
			);
			const message: ChatMessage = {
				id: "assistant-keep-double",
				role: "assistant",
				content: "Here is the plan.",
				timestamp: Date.now(),
			};

			render(MessageBubble, { message, onKeepAsDocument });
			const button = screen.getByRole("button", { name: openAsDocumentLabel });
			await fireEvent.click(button);
			await fireEvent.click(button);
			await fireEvent.click(button);

			expect(onKeepAsDocument).toHaveBeenCalledTimes(1);
			resolveKeep?.();
			await waitFor(() => {
				expect(
					screen.getByRole("button", { name: openAsDocumentLabel }),
				).not.toBeDisabled();
			});
			// Once it finished, a later press is a new question.
			await fireEvent.click(
				screen.getByRole("button", { name: openAsDocumentLabel }),
			);
			expect(onKeepAsDocument).toHaveBeenCalledTimes(2);
			resolveKeep?.();
		});

		it("shows an error toast and recovers when the create-or-open call fails", async () => {
			const onKeepAsDocument = vi.fn().mockRejectedValue(new Error("boom"));
			const message: ChatMessage = {
				id: "assistant-keep-4",
				role: "assistant",
				content: "Here is the plan.",
				timestamp: Date.now(),
			};

			render(MessageBubble, { message, onKeepAsDocument });
			await fireEvent.click(
				screen.getByRole("button", { name: openAsDocumentLabel }),
			);

			await waitFor(() => {
				const entries = get(toasts);
				expect(entries).toHaveLength(1);
				expect(entries[0]).toMatchObject({
					type: "error",
					message: chatDict.en["chat.artifacts.keepAsDocumentError"],
				});
			});
			expect(
				screen.getByRole("button", { name: openAsDocumentLabel }),
			).not.toBeDisabled();
		});
	});

	it("reveals the assistant action row on keyboard focus (focus-within)", () => {
		// ADR-0043: the action row is quiet-by-default on desktop
		// (opacity-0, reveal on group-hover) but must ALSO reveal when any
		// button inside it receives keyboard focus, so keyboard users are not
		// locked out. Structural assertion: the row carries the
		// focus-within reveal class.
		const message: ChatMessage = {
			id: "assistant-focus-within",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
		};

		const { container } = render(MessageBubble, {
			message,
			onRegenerate: vi.fn(),
		});

		const actionRow = container.querySelector(".copy-action-row");
		expect(actionRow).not.toBeNull();
		// The reveal (hover or focus-within, on a device that can hover) is the
		// block's that holds the row: follow-up-chips.spec.ts drives it.
		expect(actionRow?.closest(".message-actions")).not.toBeNull();
	});

	it("sizes every action-row icon button with the compact 28px class, keeping the touch target in CSS", () => {
		// Unified tool activity rows — the action row's buttons shrink to
		// 28x28 (radius 5) so they sit in line with the follow-up chips, and
		// the ≥44px touch target (ADR-0043) moves to a
		// `(hover: none) and (pointer: coarse)` media query on the same class,
		// which is the app-wide convention (DocumentWorkspace,
		// MobileDocumentsSheet). Tailwind's `sm:!min-h-[44px]` utilities are
		// gone: they applied on DESKTOP, never on touch.
		const message: ChatMessage = {
			id: "assistant-info-size",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
			modelDisplayName: "Model 1",
			providerDisplayName: "Local Provider",
			responseTokenCount: 10,
			totalTokenCount: 10,
		};

		render(MessageBubble, { message });

		for (const name of ["Info", "Copy message"]) {
			const button = screen.getByRole("button", { name });
			expect(button.className).toContain("action-icon-btn");
			expect(button.className).not.toContain("min-h-[44px]");
		}
	});

	it("toggles the audit-info popover on tap for touch devices", async () => {
		// ADR-0043: the info popover is hover-driven on desktop and would be
		// unreachable on touch. On a touch device, tapping the info button
		// toggles the popover open.
		const message: ChatMessage = {
			id: "assistant-info-toggle",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
			modelDisplayName: "Model 1",
			providerDisplayName: "Local Provider",
			responseTokenCount: 10,
			totalTokenCount: 10,
		};

		// isTouchDevice() mirrors matchMedia("(hover: none) and (pointer: coarse)").
		Object.defineProperty(window, "matchMedia", {
			writable: true,
			value: vi.fn().mockImplementation((query: string) => ({
				matches: query.includes("pointer: coarse"),
				media: query,
				onchange: null,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				dispatchEvent: vi.fn(),
			})),
		});

		const { container } = render(MessageBubble, { message });

		const popover = container.querySelector(".info-popover");
		expect(popover).not.toBeNull();
		// Initially closed (no tap yet).
		expect(popover?.getAttribute("data-open")).toBe("false");

		const infoButton = screen.getByRole("button", { name: "Info" });
		await fireEvent.click(infoButton);

		// Toggle opened the popover.
		expect(popover?.getAttribute("data-open")).toBe("true");

		await fireEvent.click(infoButton);
		expect(popover?.getAttribute("data-open")).toBe("false");
	});

	// Workspaces Slice E — the Info popover's "Project files" row is a way to
	// get to the Sources panel, not a report about it: clicking it opens
	// Sources and gets the popover out from under the cursor, since the row
	// says where to look next ("see Sources ↓") and leaving the popover open
	// would cover the panel it just opened.
	function buildProjectFilesMessage(): ChatMessage {
		return {
			id: "assistant-project-files",
			role: "assistant",
			content: "A bécsi útiterv szerint 10:00-kor nyit.",
			timestamp: Date.now(),
			modelDisplayName: "Model 1",
			projectFilesRead: 1,
			evidenceSummary: {
				structuredWebSearch: false,
				groups: [
					{
						sourceType: "document",
						label: "Documents",
						reranked: false,
						items: [
							{
								id: "evidence-project",
								title: "Wien itinerary.md",
								sourceType: "document",
								status: "selected",
								artifactId: "artifact-project",
								metadata: {
									projectId: "project-1",
									projectName: "Vienna trip",
								},
							},
						],
					},
				],
			},
		};
	}

	// Anchored at the start: the Info popover's own "Project files" row says
	// "see Sources ↓" in its value, so a loose /Sources/i match finds two
	// buttons here. The toggle's own name starts with "Sources" and carries a
	// count after it ("Sources · 1 considered, 1 used").
	function sourcesToggle() {
		return screen.getByRole("button", { name: /^Sources\b/ });
	}

	it("expands the Sources panel when the Info row is clicked", async () => {
		render(MessageBubble, { message: buildProjectFilesMessage() });

		// Closed until asked for.
		expect(sourcesToggle()).toHaveAttribute("aria-expanded", "false");

		await fireEvent.click(
			screen.getByRole("button", { name: /Project files/ }),
		);

		expect(sourcesToggle()).toHaveAttribute("aria-expanded", "true");
	});

	it("closes the Info popover when the Sources row is clicked", async () => {
		const { container } = render(MessageBubble, {
			message: buildProjectFilesMessage(),
		});

		// The popover opens on hover (desktop CSS) and on tap (touch), neither
		// of which exists in a test — so the tap path is what opens it here.
		Object.defineProperty(window, "matchMedia", {
			writable: true,
			value: vi.fn().mockImplementation((query: string) => ({
				matches: query.includes("pointer: coarse"),
				media: query,
				onchange: null,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				dispatchEvent: vi.fn(),
			})),
		});

		const popover = container.querySelector(".info-popover") as HTMLElement;
		expect(popover).not.toBeNull();
		await fireEvent.click(screen.getByRole("button", { name: "Info" }));
		expect(popover.className).not.toContain("info-popover-forced-closed");

		await fireEvent.click(
			screen.getByRole("button", { name: /Project files/ }),
		);

		// Forced closed: the popover must not sit over the panel it opened, and
		// the CSS hover rule must not be able to reopen it under the cursor.
		expect(popover.className).toContain("info-popover-forced-closed");
	});

	it("holds the Info popover closed until the pointer asks for it again", async () => {
		const { container } = render(MessageBubble, {
			message: buildProjectFilesMessage(),
		});

		Object.defineProperty(window, "matchMedia", {
			writable: true,
			value: vi.fn().mockImplementation((query: string) => ({
				matches: query.includes("pointer: coarse"),
				media: query,
				onchange: null,
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				dispatchEvent: vi.fn(),
			})),
		});

		const infoContainer = container.querySelector(
			".info-container",
		) as HTMLElement;
		const popover = container.querySelector(".info-popover") as HTMLElement;
		await fireEvent.click(screen.getByRole("button", { name: "Info" }));
		await fireEvent.click(
			screen.getByRole("button", { name: /Project files/ }),
		);
		expect(popover.className).toContain("info-popover-forced-closed");

		// Hiding the popover takes it out from under the pointer that pressed
		// the row, so a leave arrives on the same gesture — releasing on leave
		// put the popover straight back over the panel it had just opened.
		await fireEvent.pointerLeave(infoContainer);
		expect(popover.className).toContain("info-popover-forced-closed");

		// Coming back to the container is the deliberate re-open.
		await fireEvent.pointerEnter(infoContainer);
		expect(popover.className).not.toContain("info-popover-forced-closed");
	});

	it("keeps the forced-close rule after the hover reveal in the stylesheet", () => {
		// The press that closes Info has to beat the hover that would otherwise
		// reopen it under the pointer, and the two selectors weigh the same:
		// `.info-container:hover .info-popover` and
		// `.info-container .info-popover.info-popover-forced-closed` are three
		// class-level items each, so the LATER rule is the one that wins. Moving
		// the forced-close block above the `@media (hover: hover)` block would
		// silently restore the bug its comment describes — the popover staying up
		// over the Sources panel it had just opened — and nothing else in this
		// suite would notice, because the class is still on the element either
		// way. This test is what notices.
		const source = readFileSync(
			`${process.cwd()}/src/lib/components/chat/MessageBubble.svelte`,
			"utf-8",
		);

		// Located as RULES (a selector opening a block at the start of its own
		// line), not as text: the forced-close comment quotes the hover selector
		// on the way past, and a plain `indexOf` finds the quote — which would
		// let the rules be swapped in either direction with the test none the
		// wiser.
		const hoverSelector = ".info-container:hover .info-popover";
		const forcedClosedSelector =
			".info-container .info-popover.info-popover-forced-closed";
		const hoverAt = source.search(
			/\n\t+\.info-container:hover \.info-popover,/,
		);
		const forcedClosedAt = source.search(
			/\n\t+\.info-container \.info-popover\.info-popover-forced-closed \{/,
		);
		expect(hoverAt, "the hover reveal rule must exist").toBeGreaterThan(-1);
		expect(forcedClosedAt, "the forced-close rule must exist").toBeGreaterThan(
			-1,
		);
		expect(
			forcedClosedAt,
			"the forced-close rule must come after the hover rule, or hover wins",
		).toBeGreaterThan(hoverAt);

		// Class-level weight (classes and pseudo-classes both count). The
		// forced-close rule may be made stronger, but never weaker: weaker would
		// lose to `info-popover-open` on touch as well as to hover.
		const weight = (selector: string) => (selector.match(/[.:]/g) ?? []).length;
		expect(weight(forcedClosedSelector)).toBeGreaterThanOrEqual(
			weight(hoverSelector),
		);

		// And it has to still be a close. `!important` anywhere would be a
		// second, hidden order: a reorder could then pass this test while
		// quietly changing which rule is in charge.
		expect(source).not.toContain("!important");
		const forcedClosedRule =
			source.match(
				/\n\t+\.info-container \.info-popover\.info-popover-forced-closed \{([\s\S]*?)\n\t+\}/,
			)?.[1] ?? "";
		expect(forcedClosedRule).not.toBe("");
		expect(forcedClosedRule).toMatch(/display:\s*none/);
		expect(forcedClosedRule).toMatch(/opacity:\s*0/);
		expect(forcedClosedRule).toMatch(/pointer-events:\s*none/);
	});

	describe("a reply's Info panel is the kit's popover and its labels are its tooltips", () => {
		const read = (path: string) =>
			readFileSync(`${process.cwd()}/${path}`, "utf-8");
		const source = read("src/lib/components/chat/MessageBubble.svelte");
		// A rule at the first indent of the style block, up to its closing brace.
		const rule = (selector: string) =>
			source.match(
				new RegExp(`\\n\\t${selector} \\{([\\s\\S]*?)\\n\\t\\}`),
			)?.[1] ?? "";

		it("places the row's labels the same way", () => {
			const labels = rule("\\.timestamp-tooltip,\\n\\t\\.action-tooltip");
			expect(labels).toMatch(/bottom:\s*calc\(100% \+ var\(--space-xs\)\)/);
			expect(labels).toMatch(/transform:\s*translateX\(-50%\);/);
			expect(labels).not.toContain("translateY");
			expect(source).not.toContain("translateY(4px)");
		});

		it("opens and closes the Info panel with the kit's popover recipe", () => {
			const closed = rule("\\.info-popover");
			expect(closed).toMatch(/bottom:\s*calc\(100% \+ var\(--space-xs\)\)/);
			expect(closed).toMatch(/left:\s*0/);
			// A caller-placed popover: the kit's hidden state, its anchor and its
			// quicker close. A tooltip only fades; this grows from the button.
			expect(closed).toMatch(/display:\s*none/);
			expect(closed).toMatch(/opacity:\s*0/);
			expect(closed).toMatch(/transform:\s*scale\(0\.98\)/);
			expect(closed).toMatch(/transform-origin:\s*bottom left/);
			expect(closed).toMatch(
				/opacity var\(--duration-micro\) var\(--ease-in\)/,
			);
			expect(closed).toMatch(
				/transform var\(--duration-micro\) var\(--ease-in\)/,
			);
			expect(closed).toMatch(/display var\(--duration-micro\) allow-discrete/);
			expect(closed).toMatch(/z-index:\s*var\(--z-menu\)/);
			for (const open of [
				/\.info-container:focus-within \.info-popover \{([^}]*)\}/,
				/\n\t\.info-popover\.info-popover-open \{([^}]*)\}/,
			]) {
				const body = source.match(open)?.[1] ?? "";
				expect(body).toMatch(/display:\s*block/);
				expect(body).toMatch(/transform:\s*scale\(1\)/);
				expect(body).toMatch(
					/opacity var\(--duration-emphasis\) var\(--ease-out\)/,
				);
				expect(body).toMatch(
					/transform var\(--duration-emphasis\) var\(--ease-out\)/,
				);
			}
			// It starts at .96 and the hidden state shrinks to .98, as the kit's
			// motion table says.
			const starting =
				source.match(/@starting-style \{([\s\S]*?)\n\t\}/)?.[1] ?? "";
			expect(starting).toMatch(
				/\.info-popover[^{]*\{[^}]*opacity:\s*0;[^}]*transform:\s*scale\(0\.96\)/,
			);
			// Reduced motion: both directions read the duration tokens app.css
			// collapses to 0.01ms, so the same states arrive without movement.
			// The panel is CSS-driven, so no Svelte transition bypasses that reset.
			expect(read("src/app.css")).toMatch(
				/@media \(prefers-reduced-motion: reduce\)[\s\S]*--duration-micro: 0\.01ms/,
			);
			expect(source).not.toContain('from "svelte/transition"');
			// The bridge over the gap, as the kit's tooltip has one: it takes the
			// pointer only while the panel does, since it inherits `pointer-events`.
			expect(rule("\\.info-popover::before")).toMatch(
				/height:\s*var\(--space-xs\)/,
			);
		});

		it("draws the date under a message in the colour of the action icons beside it", () => {
			// The date and the icons share one row.
			const { container } = render(MessageBubble, {
				message: {
					id: "user-date",
					role: "user",
					content: "Plan a weekend by the lake.",
					timestamp: Date.now(),
				},
				onStartEdit: vi.fn(),
			});
			const row = container.querySelector(".copy-action-row");
			const date = row?.querySelector(".timestamp-label");
			expect(date).not.toBeNull();
			expect(row?.querySelector(".btn-icon-bare")).not.toBeNull();
			// The icons rest on `--icon-muted` and brighten to `--icon-primary`. The date is
			// a ghost button, whose own face is the text colour (white in the dark theme),
			// so it takes the same two tokens through the colour utilities, which sit in a
			// later layer than the kit's. The kit forbids a local colour on a kit control.
			const kit = read("src/lib/styles/kit/20-buttons.css");
			expect(kit).toMatch(
				/\.btn-icon,\n\.btn-icon-bare \{[^}]*color:\s*var\(--icon-muted\)/,
			);
			expect(kit).toMatch(
				/\.btn-icon-bare:hover:not\(:disabled\) \{[^}]*color:\s*var\(--icon-primary\)/,
			);
			expect(date).toHaveClass("btn-ghost", "text-icon-muted");
			expect(date?.classList.contains("hover:text-icon-primary")).toBe(true);
			const tailwind = read("tailwind.config.ts");
			expect(tailwind).toMatch(/primary:\s*'var\(--icon-primary\)'/);
			expect(tailwind).toMatch(/muted:\s*'var\(--icon-muted\)'/);
		});
	});

	it("renders styled hover tooltip labels for message action icons", () => {
		const assistantMessage: ChatMessage = {
			id: "assistant-tooltip-actions",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
		};
		const userMessage: ChatMessage = {
			id: "user-tooltip-actions",
			role: "user",
			content: "Can you revise this?",
			timestamp: Date.now(),
		};

		const { container: assistantContainer } = render(MessageBubble, {
			message: assistantMessage,
			onRegenerate: vi.fn(),
			onFork: vi.fn(),
		});

		expect(
			screen.getByRole("button", { name: "Regenerate response" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Fork from here" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Copy message" }),
		).toBeInTheDocument();
		expect(
			within(assistantContainer).getByRole("tooltip", { name: "Regenerate" }),
		).toBeInTheDocument();
		expect(
			within(assistantContainer).getByRole("tooltip", { name: "Fork" }),
		).toBeInTheDocument();
		expect(
			within(assistantContainer).getByRole("tooltip", { name: "Copy" }),
		).toBeInTheDocument();

		const { container: userContainer } = render(MessageBubble, {
			message: userMessage,
			onStartEdit: vi.fn(),
		});

		expect(
			screen.getByRole("button", { name: "Edit message" }),
		).toBeInTheDocument();
		expect(
			within(userContainer).getByRole("tooltip", { name: "Edit" }),
		).toBeInTheDocument();
		expect(
			within(userContainer).getByRole("tooltip", { name: "Copy" }),
		).toBeInTheDocument();
	});

	describe("editing a sent message happens in the composer", () => {
		const sent: ChatMessage = {
			id: "user-edit-1",
			role: "user",
			content: "Plan a weekend by the lake.",
			timestamp: Date.now(),
		};

		it("asks the page to start the edit with the message id, and opens no box of its own", async () => {
			const onStartEdit = vi.fn();
			const { container } = render(MessageBubble, {
				message: sent,
				onStartEdit,
			});

			await fireEvent.click(
				screen.getByRole("button", { name: "Edit message" }),
			);

			expect(onStartEdit).toHaveBeenCalledTimes(1);
			expect(onStartEdit).toHaveBeenCalledWith({ messageId: "user-edit-1" });
			expect(within(container).queryByRole("textbox")).not.toBeInTheDocument();
			expect(
				screen.getByText("Plan a weekend by the lake."),
			).toBeInTheDocument();
		});

		it("dims the message and hides its action row while the composer holds it", () => {
			const { container } = render(MessageBubble, {
				message: sent,
				onStartEdit: vi.fn(),
				beingEdited: true,
			});

			expect(screen.getByTestId("user-message")).toHaveClass("being-edited");
			expect(
				screen.queryByRole("button", { name: "Edit message" }),
			).not.toBeInTheDocument();
			expect(
				within(container).queryByRole("button", { name: "Copy message" }),
			).not.toBeInTheDocument();
		});

		it("is not dimmed, and keeps its action row, when it is not the one being edited", () => {
			render(MessageBubble, { message: sent, onStartEdit: vi.fn() });

			expect(screen.getByTestId("user-message")).not.toHaveClass(
				"being-edited",
			);
			expect(
				screen.getByRole("button", { name: "Edit message" }),
			).toBeInTheDocument();
		});
	});

	it("shows a source fork marker with a direct link when one child fork exists", () => {
		const message: ChatMessage = {
			id: "assistant-1",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
			sourceForks: {
				count: 1,
				forks: [
					{
						conversationId: "fork-1",
						title: "Source title (fork 1)",
						forkSequence: 1,
						createdAt: 1,
					},
				],
			},
		};

		render(MessageBubble, { message });

		expect(screen.getByTestId("fork-origin-marker")).toBeInTheDocument();
		expect(screen.getByText("Forked from this response")).toBeInTheDocument();
		expect(
			screen.getByRole("link", { name: "Open fork Source title (fork 1)" }),
		).toHaveAttribute("href", "/chat/fork-1");
	});

	it("shows count-first fork awareness with on-demand links for multiple child forks", async () => {
		const message: ChatMessage = {
			id: "assistant-1",
			role: "assistant",
			content: "Completed answer.",
			timestamp: Date.now(),
			sourceForks: {
				count: 2,
				forks: [
					{
						conversationId: "fork-1",
						title: "First fork",
						forkSequence: 1,
						createdAt: 1,
					},
					{
						conversationId: "fork-2",
						title: "Renamed second fork",
						forkSequence: 2,
						createdAt: 2,
					},
				],
			},
		};

		render(MessageBubble, { message });

		const detailsButton = screen.getByRole("button", {
			name: "2 forks from this response",
		});
		expect(detailsButton).toBeInTheDocument();
		expect(detailsButton).toHaveAttribute("aria-expanded", "false");
		await fireEvent.click(detailsButton);
		expect(detailsButton).toHaveAttribute("aria-expanded", "true");
		expect(
			screen.getByRole("link", { name: "Open fork First fork" }),
		).toHaveAttribute("href", "/chat/fork-1");
		expect(
			screen.getByRole("link", { name: "Open fork Renamed second fork" }),
		).toHaveAttribute("href", "/chat/fork-2");
	});

	// E2 — surfaces E1's completionWarningCodes (data-stream-metadata /
	// persisted assistantMetadata), including the empty-body truncation case.
	describe("completion warnings (E1 completionWarningCodes)", () => {
		it("shows a localized warning notice even when the message body is empty", () => {
			const message: ChatMessage = {
				id: "assistant-truncated",
				renderKey: "assistant-truncated",
				role: "assistant",
				content: "",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				completionWarningCodes: ["output_truncated"],
			};

			render(MessageBubble, { message });

			expect(
				screen.getByText(chatDict.en["chat.completionWarning.outputTruncated"]),
			).toBeInTheDocument();
		});

		it("renders one localized row per completion warning code", () => {
			const message: ChatMessage = {
				id: "assistant-multi-warning",
				renderKey: "assistant-multi-warning",
				role: "assistant",
				content: "Here is what I could produce.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				completionWarningCodes: ["provider_error", "non_standard_finish"],
			};

			render(MessageBubble, { message });

			expect(
				screen.getByText(chatDict.en["chat.completionWarning.providerError"]),
			).toBeInTheDocument();
			expect(
				screen.getByText(
					chatDict.en["chat.completionWarning.nonStandardFinish"],
				),
			).toBeInTheDocument();
		});

		// A turn the model stopped before it wrote its answer is saved as it is
		// (the words it wrote stay), and this notice is what tells the person.
		describe("no_final_answer", () => {
			const stoppedBeforeAnswering = (): ChatMessage => ({
				id: "assistant-no-final-answer",
				renderKey: "assistant-no-final-answer",
				role: "assistant",
				content: "I'll calculate the costs.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				completionWarningCodes: ["no_final_answer"],
			});

			afterEach(() => {
				uiLanguage.set("en");
			});

			it("shows the notice in English and keeps the words the model wrote", async () => {
				const { container } = render(MessageBubble, {
					message: stoppedBeforeAnswering(),
				});

				expect(
					screen.getByText(
						"The model stopped before writing its answer. Retry the message.",
					),
				).toBeInTheDocument();
				expect(
					container.querySelectorAll(".completion-warning-row"),
				).toHaveLength(1);
				expect(
					await screen.findByText("I'll calculate the costs."),
				).toBeInTheDocument();
			});

			it("shows the notice in Hungarian", () => {
				uiLanguage.set("hu");

				render(MessageBubble, { message: stoppedBeforeAnswering() });

				expect(
					screen.getByText(
						"A modell leállt, mielőtt megírta volna a választ. Próbáld újra az üzenetet.",
					),
				).toBeInTheDocument();
			});

			it("has its copy in both languages in the dictionary", () => {
				expect(chatDict.en["chat.completionWarning.noFinalAnswer"]).toBe(
					"The model stopped before writing its answer. Retry the message.",
				);
				expect(chatDict.hu["chat.completionWarning.noFinalAnswer"]).toBe(
					"A modell leállt, mielőtt megírta volna a választ. Próbáld újra az üzenetet.",
				);
			});

			it("is not shown while the reply is still streaming", () => {
				const { container } = render(MessageBubble, {
					message: { ...stoppedBeforeAnswering(), isStreaming: true },
				});

				expect(
					container.querySelector(".completion-warning-notice"),
				).not.toBeInTheDocument();
			});
		});

		// The FileProductionCard row already shows that job's failed state (with
		// retry/dismiss), and the assistant's own visible text explains it in
		// words, so this notice would be a third, duplicate warning — suppress
		// it here for this code only; other completion warnings are unaffected
		// (see the two tests above/below).
		it("shows no warning notice for a message with only a file-production failure", () => {
			const message: ChatMessage = {
				id: "assistant-file-production-failed-only",
				renderKey: "assistant-file-production-failed-only",
				role: "assistant",
				content: "I couldn't finish generating that file.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				completionWarningCodes: ["file_production_failed"],
			};

			const { container } = render(MessageBubble, { message });

			expect(
				container.querySelector(".completion-warning-notice"),
			).not.toBeInTheDocument();
		});

		it("shows only the other warning when file_production_failed is combined with another code", () => {
			const message: ChatMessage = {
				id: "assistant-file-production-failed-plus-other",
				renderKey: "assistant-file-production-failed-plus-other",
				role: "assistant",
				content: "I couldn't finish generating that file.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				completionWarningCodes: [
					"file_production_failed",
					"non_standard_finish",
				],
			};

			const { container } = render(MessageBubble, { message });

			expect(
				screen.getByText(
					chatDict.en["chat.completionWarning.nonStandardFinish"],
				),
			).toBeInTheDocument();
			expect(
				screen.queryByText(
					chatDict.en["chat.completionWarning.fileProductionFailed"],
				),
			).not.toBeInTheDocument();
			expect(
				container.querySelectorAll(".completion-warning-row"),
			).toHaveLength(1);
		});

		it("does not show the warning notice while the message is still streaming", () => {
			const message: ChatMessage = {
				id: "assistant-still-streaming",
				renderKey: "assistant-still-streaming",
				role: "assistant",
				content: "",
				timestamp: Date.now(),
				isStreaming: true,
				isThinkingStreaming: false,
				// A stale/pre-finalize value should not leak into the live view.
				completionWarningCodes: ["output_truncated"],
			};

			render(MessageBubble, { message });

			expect(
				screen.queryByText(
					chatDict.en["chat.completionWarning.outputTruncated"],
				),
			).not.toBeInTheDocument();
		});

		it("shows no warning notice for a normally completed message", () => {
			const message: ChatMessage = {
				id: "assistant-clean",
				renderKey: "assistant-clean",
				role: "assistant",
				content: "All good here.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
			};

			const { container } = render(MessageBubble, { message });

			expect(
				container.querySelector(".completion-warning-notice"),
			).not.toBeInTheDocument();
		});

		// R1 defect 6 — an unrecognized completionWarningCode (e.g. one a newer
		// server/deploy introduced that this client build doesn't know about
		// yet) must be skipped, not rendered as a blank row.
		it("skips an unrecognized completion-warning code instead of rendering a blank row, while still rendering known codes", () => {
			const message = {
				id: "assistant-unknown-warning",
				renderKey: "assistant-unknown-warning",
				role: "assistant",
				content: "Here is what I could produce.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				// A future server/deploy could introduce a new code before this
				// client build knows about it — simulate that with a value outside
				// the closed ChatTurnCompletionWarningCode union.
				completionWarningCodes: [
					"output_truncated",
					"a_future_code_this_build_does_not_know",
				],
			} as unknown as ChatMessage;

			const { container } = render(MessageBubble, { message });

			expect(
				screen.getByText(chatDict.en["chat.completionWarning.outputTruncated"]),
			).toBeInTheDocument();
			expect(
				container.querySelectorAll(".completion-warning-row"),
			).toHaveLength(1);
		});
	});

	// stopped-marker — a stopped response otherwise looks identical to a
	// normally completed one; this quiet chip is the only visible signal.
	describe("stopped-early marker", () => {
		it("renders the stopped-early chip for a completed message marked wasStopped", () => {
			const message: ChatMessage = {
				id: "assistant-stopped",
				renderKey: "assistant-stopped",
				role: "assistant",
				content: "Here is what I had so far.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				wasStopped: true,
			};

			render(MessageBubble, { message });

			const chip = screen.getByTestId("stopped-early-chip");
			expect(chip).toHaveTextContent(chatDict.en["chat.stoppedEarly"]);
			// The chip is a static label, not a live status. It renders for every
			// historical stopped reply, so a polite live region here would trigger
			// spurious announcements when a conversation is loaded/re-rendered.
			expect(chip).not.toHaveAttribute("role", "status");
			expect(chip).not.toHaveAttribute("aria-live");
		});

		it("does not render the stopped-early chip when wasStopped is absent", () => {
			const message: ChatMessage = {
				id: "assistant-clean-2",
				renderKey: "assistant-clean-2",
				role: "assistant",
				content: "All good here.",
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
			};

			render(MessageBubble, { message });

			expect(
				screen.queryByText(chatDict.en["chat.stoppedEarly"]),
			).not.toBeInTheDocument();
		});

		it("does not render the stopped-early chip while the message is still streaming", () => {
			const message: ChatMessage = {
				id: "assistant-stopped-streaming",
				renderKey: "assistant-stopped-streaming",
				role: "assistant",
				content: "Partial answer",
				timestamp: Date.now(),
				isStreaming: true,
				isThinkingStreaming: false,
				wasStopped: true,
			};

			render(MessageBubble, { message });

			expect(
				screen.queryByText(chatDict.en["chat.stoppedEarly"]),
			).not.toBeInTheDocument();
		});
	});

	// Chips redesign (owner-approved boards, 2026-09-15) — the provenance
	// line. Nothing in the stream used to record what the user had turned on
	// for a turn: the composer's chips were destroyed on send. Owner's rule:
	// the line shows only what the USER chose — the `userIntent` record
	// persisted with the message, plus Atlas — and never what the model did
	// by itself, so these tests are as much about what it refuses to claim as
	// about what it shows.
	describe("the assistant provenance line", () => {
		function buildProvenanceMessage(
			overrides: Partial<ChatMessage> = {},
		): ChatMessage {
			return {
				id: "assistant-provenance",
				renderKey: "assistant-provenance",
				role: "assistant",
				content: "You can give notice after the first twelve months.",
				timestamp: Date.now(),
				isStreaming: false,
				...overrides,
			};
		}

		const modelUseSkillCall = {
			type: "tool_call",
			name: "use_skill",
			input: { displayName: "Contract review" },
			status: "done",
		} as const;
		const modelWebSearchCall = {
			type: "tool_call",
			name: "research_web",
			input: {},
			status: "done",
		} as const;
		const webEvidence = {
			structuredWebSearch: true,
			groups: [
				{
					sourceType: "web",
					label: "Web",
					reranked: false,
					items: [{ id: "s1" }, { id: "s2" }, { id: "s3" }],
				},
			],
		} as ChatMessage["evidenceSummary"];

		it("is not rendered at all on a turn where the user chose nothing", () => {
			render(MessageBubble, { message: buildProvenanceMessage() });
			expect(screen.queryByTestId("message-provenance")).toBeNull();
		});

		it("names the user's skill, the forced web search and the Atlas profile, in that order", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					userIntent: {
						skill: { id: "skill-1", displayName: "Invoice reply" },
						webSearch: true,
					},
				}),
				atlasJobs: [buildAtlasJob({ profile: "in-depth" })],
			});

			const line = screen.getByTestId("message-provenance");
			expect(line.textContent).toContain(chatDict.en["messageProvenance.used"]);
			expect(
				within(line).getByTestId("message-provenance-skill").textContent,
			).toContain("Invoice reply");
			expect(
				within(line).getByTestId("message-provenance-web"),
			).toBeInTheDocument();
			expect(
				within(line).getByTestId("message-provenance-atlas").textContent,
			).toContain(chatDict.en["composerTools.atlasInDepth"]);
			expect(
				Array.from(
					line.querySelectorAll<HTMLElement>(
						'[data-testid^="message-provenance-"]',
					),
				).map((chip) => chip.dataset.testid),
			).toEqual([
				"message-provenance-skill",
				"message-provenance-web",
				"message-provenance-atlas",
			]);
		});

		// The row names itself for a screen reader by what it MEANS — what the
		// user turned on — not by the old "how this answer was made", which
		// promised the model's doings the line deliberately no longer shows.
		// `role="group"`, or the label would be dropped on a bare <div>.
		it("labels the row as the user's own choices", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					userIntent: { webSearch: true },
				}),
			});

			const line = screen.getByTestId("message-provenance");
			expect(line.getAttribute("role")).toBe("group");
			expect(line.getAttribute("aria-label")).toBe(
				chatDict.en["messageProvenance.label"],
			);
			expect(chatDict.en["messageProvenance.label"]).toBe(
				"What you turned on for this answer",
			);
		});

		// A skill the model loaded via `use_skill`, a `research_web` it ran by
		// itself, even the structured web evidence that search produced: none
		// of it is the user's choice, so the line does not render at all.
		it("shows nothing for a skill the model loaded by itself", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					thinkingSegments: [modelUseSkillCall],
				}),
			});
			expect(screen.queryByTestId("message-provenance")).toBeNull();
		});

		it("shows nothing for a web search the model ran by itself", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					thinkingSegments: [modelWebSearchCall],
					evidenceSummary: webEvidence,
				}),
			});
			expect(screen.queryByTestId("message-provenance")).toBeNull();
		});

		it("labels the skill chip with the user's pick, not a skill the model also loaded", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					thinkingSegments: [modelUseSkillCall],
					userIntent: {
						skill: { id: "skill-1", displayName: "Invoice reply" },
					},
				}),
			});

			const chip = screen.getByTestId("message-provenance-skill");
			expect(chip.textContent).toContain("Invoice reply");
			expect(chip.textContent).not.toContain("Contract review");
			expect(screen.queryByTestId("message-provenance-web")).toBeNull();
		});

		// A message persisted before the record existed: nothing is guessed
		// back out of its tool calls. Atlas is not part of the record, and
		// still shows.
		it("shows only Atlas on a legacy message that has no record", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					thinkingSegments: [modelUseSkillCall, modelWebSearchCall],
					evidenceSummary: webEvidence,
				}),
				atlasJobs: [buildAtlasJob({ profile: "in-depth" })],
			});

			const line = screen.getByTestId("message-provenance");
			expect(within(line).queryByTestId("message-provenance-skill")).toBeNull();
			expect(within(line).queryByTestId("message-provenance-web")).toBeNull();
			expect(
				within(line).getByTestId("message-provenance-atlas"),
			).toBeInTheDocument();
		});

		it("draws its chips at the in-message size, with no remove control", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					userIntent: { webSearch: true },
				}),
			});

			const chip = screen.getByTestId("message-provenance-web");
			expect(chip.dataset.chipSize).toBe("message");
			// 3.0: the web source pill carries the accent, like the skill chip.
			expect(chip.dataset.chipTint).toBe("accent");
			expect(chip.querySelector("button")).toBeNull();
		});

		it("counts the sources a forced web search actually retrieved", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					userIntent: { webSearch: true },
					thinkingSegments: [modelWebSearchCall],
					evidenceSummary: webEvidence,
				}),
			});

			expect(
				screen.getByTestId("message-provenance-web").textContent,
			).toContain(
				chatDict.en["messageProvenance.webSources"].replace("{count}", "3"),
			);
		});

		it("stays out of the way until the turn is finished", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					isStreaming: true,
					userIntent: { webSearch: true },
				}),
			});
			expect(screen.queryByTestId("message-provenance")).toBeNull();
		});

		// "Used" is a claim about how the answer was made. A job that failed or
		// was cancelled made nothing, so it does not get a chip; a succeeded
		// one on the same message still does.
		it("does not claim Atlas for a job that failed or was cancelled", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage(),
				atlasJobs: [
					buildAtlasJob({ id: "atlas-failed", status: "failed" }),
					buildAtlasJob({
						id: "atlas-cancelled",
						status: "cancelled",
						profile: "exhaustive",
					}),
				],
			});
			expect(screen.queryByTestId("message-provenance")).toBeNull();

			cleanup();
			render(MessageBubble, {
				message: buildProvenanceMessage(),
				atlasJobs: [
					buildAtlasJob({ id: "atlas-failed", status: "failed" }),
					buildAtlasJob({
						id: "atlas-done",
						status: "succeeded",
						profile: "in-depth",
					}),
				],
			});
			const line = screen.getByTestId("message-provenance");
			expect(
				within(line).getAllByTestId("message-provenance-atlas"),
			).toHaveLength(1);
			expect(
				within(line).getByTestId("message-provenance-atlas").textContent,
			).toContain(chatDict.en["composerTools.atlasInDepth"]);
		});

		it("never appears on a user turn", () => {
			render(MessageBubble, {
				message: buildProvenanceMessage({
					role: "user",
					userIntent: { webSearch: true },
				}),
			});
			expect(screen.queryByTestId("message-provenance")).toBeNull();
		});
	});

	// Chips redesign — the composer's chips survive the send onto the user
	// bubble, and a quote that was expanded into the message on the way out is
	// recognised back out of it (matched against this message's own persisted
	// outline, never guessed) so the bubble shows the quote rather than a
	// paragraph of the document's prose.
	describe("the user bubble's chips", () => {
		const OUTLINE = [
			{
				level: 2,
				title: "2.3 Break clause",
				offset: 0,
				preview: "Either party may terminate on six months' notice",
			},
		];

		function buildQuotedUserMessage(content: string): ChatMessage {
			return {
				id: "user-quoted",
				renderKey: "user-quoted",
				role: "user",
				content,
				timestamp: Date.now(),
				attachments: [
					{
						id: "att-1",
						artifactId: "artifact-lease",
						name: "Lease agreement 2026.pdf",
						type: "source_document",
						mimeType: "application/pdf",
						sizeBytes: 482_112,
						conversationId: "conv-1",
						createdAt: Date.now(),
						outline: OUTLINE,
					},
				] as ChatMessage["attachments"],
			};
		}

		it("shows the quote it was sent with instead of the pasted prose", () => {
			render(MessageBubble, {
				message: buildQuotedUserMessage(
					"2.3 Break clause: Either party may terminate on six months' notice…\n\nCan we get out of this early?",
				),
			});

			const chip = screen.getByTestId("user-bubble-quote-chip");
			expect(chip.dataset.chipKind).toBe("quote");
			expect(chip.dataset.chipSize).toBe("message");
			expect(chip.textContent).toContain("2.3 Break clause");

			const bubble = screen.getByTestId("user-message");
			expect(bubble.textContent).toContain("Can we get out of this early?");
			expect(bubble.textContent).not.toContain(
				"Either party may terminate on six months' notice…",
			);
		});

		// The safe direction to fail: prose eaten as a quote would lose the
		// user's own words, so a block that matches no persisted heading stays
		// in the body untouched.
		it("leaves prose alone when it matches no persisted heading", () => {
			render(MessageBubble, {
				message: buildQuotedUserMessage(
					"Break clause: what does it actually say?\n\nAnd the rest.",
				),
			});

			expect(screen.queryByTestId("user-bubble-quote-chip")).toBeNull();
			expect(screen.getByTestId("user-message").textContent).toContain(
				"Break clause: what does it actually say?",
			);
		});
	});

	// F16: a create_artifact / edit_artifact call reaches the browser only once the
	// model has written the whole item, so its row and card always arrived late into
	// the rail ABOVE the text and pushed the words being read down. They are what the
	// turn made, so they are drawn after the text.
	describe("what the turn made (create_artifact / edit_artifact rows and cards)", () => {
		function buildArtifactMessage(
			overrides: Partial<ChatMessage> = {},
		): ChatMessage {
			return {
				id: "assistant-made-something",
				renderKey: "assistant-made-something",
				role: "assistant",
				content: "Rendben, összeállítom a tervet.",
				timestamp: Date.now(),
				isStreaming: false,
				thinkingSegments: [
					{
						type: "tool_call",
						callId: "call-create",
						name: "create_artifact",
						input: {
							artifactType: "document",
							title: "Weekend plan",
							body: "# Weekend plan",
						},
						status: "done",
						metadata: {
							ok: true,
							artifactId: "artifact-1",
							artifactKind: "document",
							artifactTitle: "Weekend plan",
						},
					},
				],
				...overrides,
			};
		}

		it("draws the row and the card after the text, in a block of their own", () => {
			const { container } = render(MessageBubble, {
				message: buildArtifactMessage(),
				conversationId: "conv-1",
			});

			const prose = container.querySelector(".prose-container");
			const made = container.querySelector(
				'[data-testid="message-deliverables"]',
			);
			expect(prose).not.toBeNull();
			expect(made).not.toBeNull();
			expect(
				(prose?.compareDocumentPosition(made as Node) ?? 0) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
			expect(
				made?.querySelector('[data-testid="tool-activity-row"]'),
			).not.toBeNull();
			expect(
				made?.querySelector('[data-testid="tool-activity-standalone-card"]'),
			).not.toBeNull();
			// Nowhere else: not in the rail above the text.
			expect(
				container.querySelectorAll('[data-testid="tool-activity-row"]'),
			).toHaveLength(1);
			expect(
				container.querySelectorAll(
					'[data-testid="tool-activity-standalone-card"]',
				),
			).toHaveLength(1);
		});

		it("keeps the other tools in the rail and out of the block", () => {
			const message = buildArtifactMessage();
			message.thinkingSegments = [
				{
					type: "tool_call",
					callId: "call-search",
					name: "research_web",
					input: { query: "museums in Vienna" },
					status: "done",
					outputSummary: "Reviewed 2 sources",
				},
				...(message.thinkingSegments ?? []),
			];
			const { container } = render(MessageBubble, {
				message,
				conversationId: "conv-1",
			});

			const made = container.querySelector(
				'[data-testid="message-deliverables"]',
			);
			expect(
				made?.querySelectorAll('[data-testid="tool-activity-row"]'),
			).toHaveLength(1);
			expect(made?.textContent).not.toContain("museums in Vienna");
			// The rail still has its summary of the search, without the item.
			const summary = container.querySelector(
				'[data-testid="tool-activity-summary"]',
			);
			expect(summary).not.toBeNull();
			expect(summary?.textContent).not.toContain("Weekend plan");
		});

		it("draws a card for each different picture of one turn", async () => {
			const takes = ["1", "2", "3"].map((n) =>
				imageTake({ toolCallId: `call-set-${n}` }),
			);
			const { container } = render(MessageBubble, {
				message: buildArtifactMessage({
					thinkingSegments: takes.map((take, index) => ({
						type: "tool_call" as const,
						callId: `call-set-${index + 1}`,
						name: "make_image",
						input: { prompt: `picture ${index + 1}`, title: "Picture" },
						status: "done" as const,
						metadata: {
							ok: true,
							imageStatus: "succeeded",
							imageCardId: `card-set-${index + 1}`,
							imageTakeId: take.id,
							imageTitle: "Picture",
						},
					})),
				}),
				conversationId: "conv-1",
				imageCards: takes.map((take, index) =>
					imageCard([take], { id: `card-set-${index + 1}` }),
				),
			});

			await waitFor(() => {
				expect(
					container.querySelectorAll(
						'[data-testid="message-deliverables"] [data-testid="image-card-body"]',
					),
				).toHaveLength(3);
			});
		});

		it("draws one picture card per card, after the text, however many make_image calls made its takes", async () => {
			const first = imageTake({ toolCallId: "call-pic-1" });
			const second = imageTake({ toolCallId: "call-pic-2" });
			const pictureCall = (callId: string, takeId: string) => ({
				type: "tool_call" as const,
				callId,
				name: "make_image",
				input: { prompt: "a cosy room", title: "Cosy room" },
				status: "done" as const,
				metadata: {
					ok: true,
					imageStatus: "succeeded",
					imageCardId: "card-1",
					imageTakeId: takeId,
					imageTitle: "Cosy room",
				},
			});
			const { container } = render(MessageBubble, {
				message: buildArtifactMessage({
					thinkingSegments: [
						pictureCall("call-pic-1", first.id),
						pictureCall("call-pic-2", second.id),
					],
				}),
				conversationId: "conv-1",
				imageCards: [imageCard([first, second])],
			});

			const made = container.querySelector(
				'[data-testid="message-deliverables"]',
			);
			await waitFor(() => {
				expect(
					made?.querySelectorAll('[data-testid="image-card-body"]'),
				).toHaveLength(1);
			});
			expect(
				made?.querySelectorAll('[data-testid="tool-activity-standalone-card"]'),
			).toHaveLength(1);
			const prose = container.querySelector(".prose-container");
			expect(
				(prose?.compareDocumentPosition(made as Node) ?? 0) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
		});

		it("finds a running make_image call's card by the take made for it", async () => {
			const running = imageTake({
				toolCallId: "call-pic-run",
				status: "running",
				phase: "rendering",
				fileId: null,
			});
			const { container } = render(MessageBubble, {
				message: buildArtifactMessage({
					isStreaming: true,
					thinkingSegments: [
						{
							type: "tool_call",
							callId: "call-pic-run",
							name: "make_image",
							input: { prompt: "a cosy room", title: "Cosy room" },
							status: "running",
						},
					],
				}),
				conversationId: "conv-1",
				imageCards: [imageCard([running], { pickedTakeId: null })],
			});

			await waitFor(() => {
				expect(
					container.querySelector(
						'[data-testid="message-deliverables"] [data-testid="image-card-body"]',
					),
				).not.toBeNull();
			});
		});

		it("follows the chat's picture cards as they change while the call still runs", async () => {
			const first = imageTake({
				toolCallId: "call-pic-live",
				status: "running",
				phase: "rendering",
				fileId: null,
			});
			const message = buildArtifactMessage({
				isStreaming: true,
				thinkingSegments: [
					{
						type: "tool_call",
						callId: "call-pic-live",
						name: "make_image",
						input: { prompt: "a cosy room", title: "Cosy room" },
						status: "running",
					},
				],
			});
			const { container, rerender } = render(MessageBubble, {
				message,
				conversationId: "conv-1",
				imageCards: [imageCard([first], { pickedTakeId: null })],
			});
			await waitFor(() =>
				expect(
					container.querySelector('[data-testid="image-card-body"]'),
				).toHaveAttribute("data-state", "making"),
			);
			await rerender({
				message,
				conversationId: "conv-1",
				imageCards: [
					imageCard(
						[
							{ ...first, status: "succeeded", phase: null, fileId: "landed" },
							imageTake({
								origin: "auto_retry",
								held: true,
								retryOf: first.id,
								status: "running",
								fileId: null,
							}),
						],
						{ pickedTakeId: null },
					),
				],
			});
			await waitFor(() =>
				expect(
					container.querySelector('[data-testid="image-card-body"]'),
				).toHaveAttribute("data-state", "ready"),
			);
		});

		it("finds a running make_video call's card by the take made for it, and its Stop reaches the page", async () => {
			const running = videoTake({
				id: "video-take-live",
				toolCallId: "call-video-run",
				status: "running",
				phase: "rendering",
				phaseAt: Date.now(),
				clip: null,
			});
			const onVideoAction = vi.fn(async () => undefined);
			const { container } = render(MessageBubble, {
				message: buildArtifactMessage({
					isStreaming: true,
					content: "",
					thinkingSegments: [
						{
							type: "tool_call",
							callId: "call-video-run",
							name: "make_video",
							input: { title: "Harbour at dusk" },
							status: "running",
						},
					],
				}),
				conversationId: "conv-1",
				// The body names no card: the call's own take is the only way to the
				// card, exactly as a picture row finds its card.
				videoCards: [videoCard(running, { id: "video-card-live" })],
				onVideoAction,
			});

			await waitFor(() =>
				expect(
					container.querySelector(
						'[data-testid="message-deliverables"] [data-testid="video-card-body"]',
					),
				).not.toBeNull(),
			);
			await fireEvent.click(screen.getByTestId("video-card-stop"));
			expect(onVideoAction).toHaveBeenCalledWith({
				type: "stop",
				takeId: "video-take-live",
			});
		});

		it("has no block for a message that made nothing", () => {
			const { container } = render(MessageBubble, {
				message: buildArtifactMessage({ thinkingSegments: [] }),
			});

			expect(
				container.querySelector('[data-testid="message-deliverables"]'),
			).toBeNull();
		});

		it("counts a running create_artifact call as progress, not as 'preparing'", () => {
			const running = buildArtifactMessage({
				content: "",
				isStreaming: true,
				thinkingSegments: [
					{
						type: "tool_call",
						callId: "call-create",
						name: "create_artifact",
						input: {
							artifactType: "document",
							title: "Weekend plan",
							body: "# Weekend plan",
						},
						status: "running",
					},
				],
			});
			const { container } = render(MessageBubble, { message: running });

			expect(container.querySelector(".preparing-status")).toBeNull();
			// The skeleton card stands where the finished one will.
			expect(
				container.querySelector(
					'[data-testid="message-deliverables"] [data-testid="tool-activity-standalone-card"]',
				),
			).not.toBeNull();

			// Without any activity yet the same message does say it is preparing.
			const { container: bare } = render(MessageBubble, {
				message: buildArtifactMessage({
					content: "",
					isStreaming: true,
					thinkingSegments: [],
				}),
			});
			expect(bare.querySelector(".preparing-status")).not.toBeNull();
		});
	});

	// Task 4 — a `files` call that found something is drawn as the compact strip
	// (FilesStrip.svelte) under the reply's prose, not as a tool-activity row:
	// one strip per call, in segment order, inside the same deliverables block as
	// the artifact cards. The strip's own list and viewer are covered by
	// FilesStrip.test.ts; here the message's assembly is the subject.
	describe("the files a files call found (the strip)", () => {
		function pictureCard(name: string, fileId: number) {
			return {
				name,
				path: `/Photos/${name}`,
				size: 2_400_000,
				mtime: "2025-06-01T09:00:00Z",
				contentType: "image/jpeg",
				previewUrl: `/api/connections/nextcloud/preview?fileId=${fileId}&size=192`,
				viewUrl: `/api/connections/nextcloud/preview?fileId=${fileId}&size=1600`,
				webUrl: `https://cloud.example.com/apps/files/?fileid=${fileId}`,
			};
		}

		function documentCard(name: string, fileId: number) {
			return {
				name,
				path: `/Documents/${name}`,
				size: 48_000,
				mtime: null,
				contentType: "application/pdf",
				previewUrl: null,
				viewUrl: null,
				webUrl: `https://cloud.example.com/apps/files/?fileid=${fileId}`,
			};
		}

		function buildFilesMessage(
			segments: NonNullable<ChatMessage["thinkingSegments"]>,
		): ChatMessage {
			return {
				id: "assistant-found-files",
				renderKey: "assistant-found-files",
				role: "assistant",
				content: "Megtaláltam a negyedéves jelentéseket.",
				timestamp: Date.now(),
				isStreaming: false,
				thinkingSegments: segments,
			};
		}

		function filesCall(
			callId: string,
			cards: ToolCallFileCard[],
			total: number = cards.length,
		): NonNullable<ChatMessage["thinkingSegments"]>[number] {
			return {
				type: "tool_call",
				callId,
				name: "files",
				input: { action: "search", query: "Q3 report" },
				status: "done",
				files: { connectionId: "conn-1", cards, total },
			};
		}

		it("draws a files call as a strip below the prose, not as a row", () => {
			const { container } = render(MessageBubble, {
				message: buildFilesMessage([
					filesCall("call-files", [
						pictureCard("IMG_2043.jpg", 42),
						documentCard("Q3 report.pdf", 43),
					]),
				]),
				conversationId: "conv-1",
			});

			const prose = container.querySelector(".prose-container");
			const made = container.querySelector(
				'[data-testid="message-deliverables"]',
			);
			expect(prose).not.toBeNull();
			expect(made).not.toBeNull();
			expect(
				(prose?.compareDocumentPosition(made as Node) ?? 0) &
					Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
			// The strip, with its one picture: the call's picture is what it draws.
			expect(made?.querySelector(".fs-block")).not.toBeNull();
			expect(
				within(made as HTMLElement).getByRole("button", {
					name: /^Open IMG_2043\.jpg, picture 1 of 1$/,
				}),
			).toBeInTheDocument();
			// …and the old file-card row is gone: no activity row for the call and
			// no card panel repeating the strip underneath it.
			expect(
				container.querySelector(
					'[data-testid="tool-activity-row"][data-icon-type="files"]',
				),
			).toBeNull();
			expect(made?.querySelector("a.act-file")).toBeNull();
			expect(
				container.querySelector('[data-testid="files-remainder"]'),
			).toBeNull();
			// The rail's summary strip must not repeat the call as a step either:
			// a card-drawing `files` call is no rail item, so it adds no "Files"
			// count to the strip (a regression would show "Files 1 action").
			expect(
				container.querySelector('[data-testid="tool-activity-summary"]'),
			).toBeNull();
			expect(container.textContent).not.toContain("Files 1 action");
		});

		it("merges two files calls into one strip, capped at six files", () => {
			const first = [1, 2, 3, 4].map((id) => pictureCard(`IMG_${id}.jpg`, id));
			// The second call found the same first picture again, plus three new ones.
			const second = [
				first[0],
				...[5, 6, 7].map((id) => pictureCard(`IMG_${id}.jpg`, id)),
			];
			const { container } = render(MessageBubble, {
				message: buildFilesMessage([
					filesCall("call-search", first, 4),
					filesCall("call-list", second, 4),
				]),
				conversationId: "conv-1",
			});

			const made = container.querySelector(
				'[data-testid="message-deliverables"]',
			) as HTMLElement;
			// ONE strip for the whole reply: a reply that searched twice must not
			// stack two rows two pixels apart.
			const strips = made.querySelectorAll(".fs-block");
			expect(strips).toHaveLength(1);
			// Six files at most across both calls, each file once: three picture
			// tiles and the count tile that covers the three it leaves out.
			const tiles = made.querySelectorAll(".fs-tile");
			expect(tiles).toHaveLength(4);
			expect(
				made.querySelector('[data-testid="files-strip-count"]'),
			).toHaveTextContent("+3");
			const pictures = [
				...made.querySelectorAll<HTMLImageElement>(".fs-tile img"),
			];
			// Three picture tiles plus the count tile's cover.
			expect(pictures).toHaveLength(4);
			expect(new Set(pictures.map((img) => img.getAttribute("src"))).size).toBe(
				4,
			);
			// The count tile tells the story; there is no reply-level remainder line.
			expect(
				container.querySelector('[data-testid="files-remainder"]'),
			).toBeNull();
			expect(made.querySelector(".act-files-more")).toBeNull();
		});

		it("keeps a cardless files call in the thinking rail", () => {
			const { container } = render(MessageBubble, {
				message: buildFilesMessage([filesCall("call-files", [], 0)]),
				conversationId: "conv-1",
			});

			expect(
				container.querySelector('[data-testid="message-deliverables"]'),
			).toBeNull();
			expect(container.querySelector(".fs-block")).toBeNull();
			expect(container.querySelector(".fs-card")).toBeNull();
			// The step still happened, and the rail still says so.
			expect(
				container.querySelector('[data-testid="tool-activity-summary"]')
					?.textContent,
			).toContain("Files");
		});
	});

	describe("Follow-up suggestion chips (owner idea, variant A)", () => {
		function buildFollowUpMessage(
			overrides: Partial<ChatMessage> = {},
		): ChatMessage {
			return {
				id: "assistant-follow-ups",
				renderKey: "assistant-follow-ups",
				role: "assistant",
				content: "Completed answer.",
				timestamp: Date.now(),
				isStreaming: false,
				followUps: ["What about the sequel?", "Any similar examples?"],
				...overrides,
			};
		}

		it("renders a chip per follow-up on the latest assistant message", () => {
			render(MessageBubble, {
				message: buildFollowUpMessage(),
				isLast: true,
			});

			expect(
				screen.getByRole("button", {
					name: chatDict.en["messageBubble.followUpAriaLabel"].replace(
						"{question}",
						"What about the sequel?",
					),
				}),
			).toBeInTheDocument();
			expect(
				screen.getByRole("button", {
					name: chatDict.en["messageBubble.followUpAriaLabel"].replace(
						"{question}",
						"Any similar examples?",
					),
				}),
			).toBeInTheDocument();
		});

		it("does not render chips on an older assistant message", () => {
			render(MessageBubble, {
				message: buildFollowUpMessage(),
				isLast: false,
			});

			expect(
				screen.queryByText("What about the sequel?"),
			).not.toBeInTheDocument();
		});

		it("does not render chips on a user message", () => {
			render(MessageBubble, {
				message: {
					...buildFollowUpMessage(),
					role: "user",
				},
				isLast: true,
			});

			expect(
				screen.queryByText("What about the sequel?"),
			).not.toBeInTheDocument();
		});

		it("does not render chips in a read-only conversation", () => {
			render(MessageBubble, {
				message: buildFollowUpMessage(),
				isLast: true,
				readOnly: true,
			});

			expect(
				screen.queryByText("What about the sequel?"),
			).not.toBeInTheDocument();
		});

		it("does not render anything when the message has no follow-ups", () => {
			const { container } = render(MessageBubble, {
				message: buildFollowUpMessage({ followUps: undefined }),
				isLast: true,
			});

			expect(container.querySelector(".follow-up-chip")).toBeNull();
			expect(container.querySelector(".follow-up-row")).toBeNull();
		});

		// Task 15 (the owner's call, reversing F17): the chips show only on hover,
		// like the icon row above them, and with it. One reveal rule on the block
		// that holds both rows, so they are revealed together (a hover, or keyboard
		// focus in either row) and hidden on opacity alone, the space kept: the
		// reveal moves nothing. Below md (the touch rule of the icon row) both stay
		// visible.
		it("reveals the chips with the icon row: one hover/focus-within rule on the block that holds both", () => {
			const { container } = render(MessageBubble, {
				message: buildFollowUpMessage(),
				isLast: true,
			});

			const chip = container.querySelector(".follow-up-chip");
			const block = chip?.closest(".message-actions");
			expect(block).not.toBeNull();
			// The reveal itself (hover capability, focus-within, opacity only) is
			// driven for real in follow-up-chips.spec.ts.
			expect(block?.querySelector(".copy-action-row")).not.toBeNull();
			// Neither row has a reveal of its own, which could let them drift apart.
			expect(
				container.querySelector(".copy-action-row")?.className,
			).not.toMatch(/opacity/);
			expect(chip?.closest(".follow-up-row")?.className).not.toMatch(/opacity/);

			const source = readFileSync(
				`${process.cwd()}/src/lib/components/chat/MessageBubble.svelte`,
				"utf-8",
			);
			const rowRule =
				source.match(/\n\t\.follow-up-row \{([\s\S]*?)\n\t\}/)?.[1] ?? "";
			expect(rowRule).toMatch(/padding-top:\s*var\(--space-/);
		});

		it("renders a single chip when the control model repeats a suggestion", () => {
			render(MessageBubble, {
				message: buildFollowUpMessage({
					followUps: ["What about the sequel?", "What about the sequel?"],
				}),
				isLast: true,
			});

			expect(
				screen.getAllByRole("button", {
					name: chatDict.en["messageBubble.followUpAriaLabel"].replace(
						"{question}",
						"What about the sequel?",
					),
				}),
			).toHaveLength(1);
		});

		// The owner reported chips being cut "after 5 words and just followed
		// by …". The chip must carry the whole question, and its stylesheet
		// must not re-introduce the single-line ellipsis clamp that did it.
		it("renders a long question in full, with no ellipsis clamp on the chip", () => {
			const longQuestion =
				"How would the packing list change if the forecast turns to steady rain all weekend?";
			const { container } = render(MessageBubble, {
				message: buildFollowUpMessage({ followUps: [longQuestion] }),
				isLast: true,
			});

			const chip = container.querySelector(".follow-up-chip");
			expect(chip).not.toBeNull();
			expect(chip?.textContent?.trim()).toBe(longQuestion);
			expect(chip?.textContent).not.toContain("…");

			const source = readFileSync(
				`${process.cwd()}/src/lib/components/chat/MessageBubble.svelte`,
				"utf-8",
			);
			const chipRule =
				source.match(/\n\t\.follow-up-chip \{([\s\S]*?)\n\t\}/)?.[1] ?? "";
			expect(chipRule).not.toBe("");
			expect(chipRule).not.toMatch(/text-overflow:\s*ellipsis/);
			expect(chipRule).not.toMatch(/white-space:\s*nowrap/);
			expect(chipRule).not.toMatch(/max-width:\s*\d/);
			expect(chipRule).toMatch(/white-space:\s*normal/);
			expect(chipRule).toMatch(/text-align:\s*left/);
			// The row has to be free to wrap at any width for a full-width
			// chip to have anywhere to go.
			expect(source).toMatch(
				/\.copy-action-row \{[\s\S]*?flex-wrap:\s*wrap[\s\S]*?\n\t\}/,
			);
		});

		it("sends the chip's text as the next user message when clicked", async () => {
			const onSendFollowUp = vi.fn();
			render(MessageBubble, {
				message: buildFollowUpMessage(),
				isLast: true,
				onSendFollowUp,
			});

			await fireEvent.click(screen.getByText("What about the sequel?"));

			expect(onSendFollowUp).toHaveBeenCalledWith({
				text: "What about the sequel?",
			});
		});

		it("reports the click to activity analytics", async () => {
			render(MessageBubble, {
				message: buildFollowUpMessage(),
				conversationId: "conv-1",
				isLast: true,
				onSendFollowUp: vi.fn(),
			});

			await fireEvent.click(screen.getByText("What about the sequel?"));

			expect(analyticsMock.recordFollowUpClicked).toHaveBeenCalledWith(
				"What about the sequel?",
				"conv-1",
				"assistant-follow-ups",
			);
		});
	});

	// "Ask me first": a reply that paused to ask the person is stored as segments, the
	// consecutive assistant rows of one reply, and the page draws them as one reply.
	// MessageArea works out each row's place (reply-segments.ts); the bubble draws what
	// the place says. A segment the reply goes on from has no buttons of its own, a
	// segment that carries on has no top gap and starts no new line of reasoning, and the
	// question a segment asked is the last thing in it (the card, then its folded line).
	describe("a reply drawn in segments (Ask me first)", () => {
		const FIRST_WORDS =
			"The biggest fork is the shape of the day itself, so let's settle that first.";
		const SECOND_WORDS = "A party at home it is. Here is the plan.";

		const WAY: AskQuestion = {
			question: "Which way should we take it?",
			options: [
				{
					label: "A party at home",
					note: "Easiest to organise, and the whole family can come",
					recommended: true,
				},
				{ label: "Dinner out, just close family" },
			],
		};

		function place(overrides: Partial<ReplyPlace> = {}): ReplyPlace {
			return {
				firstMessageId: "assistant-seg-1",
				segmentIds: ["assistant-seg-1"],
				continuesAbove: false,
				continuedBelow: false,
				question: null,
				copyText: null,
				userIntent: null,
				drawsSources: true,
				sources: null,
				...overrides,
			};
		}

		function asked(overrides: Partial<AskQuestionDto> = {}): AskQuestionDto {
			return {
				id: "q-1",
				conversationId: "conv-1",
				assistantMessageId: "assistant-seg-1",
				toolCallId: "call-ask",
				questions: [WAY],
				status: "waiting",
				answer: null,
				createdAt: 1_700_000_000_000,
				...overrides,
			};
		}

		const answeredWithTheParty: Partial<AskQuestionDto> = {
			status: "answered",
			answer: {
				kind: "answered",
				answers: [{ picked: [0], ownWords: null }],
			},
		};

		function segment(overrides: Partial<ChatMessage> = {}): ChatMessage {
			return {
				id: "assistant-seg-1",
				renderKey: "assistant-seg-1",
				role: "assistant",
				content: FIRST_WORDS,
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				...overrides,
			};
		}

		it("keeps waiting pause visible then removes its stale chip when the answered reply continues", async () => {
			const scope = {
				version: 1,
				turnId: "ask-turn",
				segmentId: "ask-segment",
				attemptId: "terminal",
				stepId: "terminal:0",
				phase: "working",
			} as const;
			const event = {
				...scope,
				sequence: 1,
				type: "completion",
				completion: {
					version: 1,
					turnId: scope.turnId,
					segmentId: scope.segmentId,
					phase: "working",
					outcome: "paused",
					stopCause: "ask_pause",
					workingStopCause: "ask_pause",
					closingAttempted: false,
				},
			} as const;
			const message = segment({
				content: "",
				normalChatOutput: { version: 1, events: [event] },
			});
			const before = JSON.stringify(message.normalChatOutput);
			const question = asked();
			const { rerender } = render(MessageBubble, {
				message,
				replyPlace: place({ continuedBelow: true, question }),
				askQuestion: question,
				joinedBelow: true,
			});
			expect(screen.getByTestId("normal-chat-output-status")).toHaveTextContent(
				chatDict.en["chat.output.paused"],
			);
			expect(screen.getByTestId("ask-card")).toBeVisible();
			const answered = asked(answeredWithTheParty);
			await rerender({
				message,
				replyPlace: place({ continuedBelow: true, question: answered }),
				askQuestion: answered,
				joinedBelow: true,
			});
			expect(screen.getByTestId("ask-folded")).toHaveTextContent(
				"A party at home",
			);
			expect(screen.queryByTestId("normal-chat-output-status")).toBeNull();
			expect(normalChatOutputView(message)?.completion).toEqual(
				event.completion,
			);
			expect(JSON.stringify(message.normalChatOutput)).toBe(before);
		});

		it("does not claim an answer already in flight is waiting for the person", () => {
			const scope = {
				version: 1,
				turnId: "t",
				segmentId: "s",
				attemptId: "a",
				stepId: "w",
				phase: "working",
			} as const;
			const question = asked({ ...answeredWithTheParty, status: "answering" });
			const message = segment({
				normalChatOutput: {
					version: 1,
					events: [
						{
							...scope,
							sequence: 1,
							type: "completion",
							completion: {
								version: 1,
								turnId: "t",
								segmentId: "s",
								phase: "working",
								outcome: "paused",
								stopCause: "ask_pause",
								workingStopCause: "ask_pause",
								closingAttempted: false,
							},
						},
					],
				},
			});
			render(MessageBubble, {
				message,
				replyPlace: place({ continuedBelow: true, question }),
				askQuestion: question,
			});
			expect(screen.getByTestId("ask-folded")).toBeVisible();
			expect(screen.queryByTestId("normal-chat-output-status")).toBeNull();
		});

		it.each(["failed", "incomplete", "stopped"] as const)(
			"retains a %s status even with continuation context",
			(outcome) => {
				const scope = {
					version: 1,
					turnId: "t",
					segmentId: "s",
					attemptId: "a",
					stepId: "c",
					phase: "closing",
				} as const;
				const stopCause =
					outcome === "stopped" ? "user_stop" : "transport_error";
				const message = segment({
					normalChatOutput: {
						version: 1,
						events: [
							{
								...scope,
								sequence: 1,
								type: "completion",
								completion: {
									version: 1,
									turnId: "t",
									segmentId: "s",
									phase: "closing",
									outcome,
									stopCause,
									workingStopCause: stopCause,
									closingAttempted: true,
								},
							},
						],
					},
				});
				const question = asked(answeredWithTheParty);
				render(MessageBubble, {
					message,
					replyPlace: place({ continuedBelow: true, question }),
					askQuestion: question,
				});
				expect(
					screen.getByTestId("normal-chat-output-status"),
				).toHaveTextContent(chatDict.en[`chat.output.${outcome}`]);
			},
		);

		// The ask call as the first segment stores it: it paused the reply.
		const askCall = {
			type: "tool_call",
			callId: "call-ask",
			name: "ask_user",
			input: { questions: [WAY] },
			status: "done",
			outputSummary: "Waiting for the user's answer.",
			metadata: { paused: true, questionId: "q-1" },
		} as const;

		const searchCall = {
			type: "tool_call",
			callId: "call-search",
			name: "research_web",
			input: { query: "venues for 30 guests" },
			status: "done",
			outputSummary: "Reviewed 2 sources",
		} as const;

		const aWrite = {
			id: "pw-1",
			conversationId: "conv-1",
			assistantMessageId: "assistant-seg-1",
			status: "pending" as const,
			provider: "nextcloud" as const,
			createdAt: 1,
			preview: {
				title: "Save note.txt to /AlfyAI",
				detail: "files.put — /AlfyAI/note.txt",
				reversible: true,
				destructive: false,
				withinAllowlist: true,
				warnings: [],
			},
		};

		const answerBy = (label: string) =>
			screen
				.getAllByTestId("ask-option")
				.find((option) => option.textContent?.includes(label)) as HTMLElement;

		/** The bubble's outer element, the one that holds its body, its buttons and its chips. */
		const rootOf = () =>
			screen.getByTestId("assistant-message").parentElement as HTMLElement;

		beforeEach(() => {
			uiLanguage.set("en");
			sessionStorage.clear();
		});

		afterEach(() => {
			vi.useRealTimers();
			vi.restoreAllMocks();
		});

		it("draws no action row and no follow-up chips on a continued segment", async () => {
			const message = segment({
				followUps: ["What about the guests?", "Any gift ideas?"],
				// The provenance line would say this on a segment that ended its reply.
				userIntent: { webSearch: true },
			});
			const { container, rerender } = render(MessageBubble, {
				message,
				isLast: true,
				onRegenerate: vi.fn(),
				onSendFollowUp: vi.fn(),
				replyPlace: place({ continuedBelow: true }),
			});

			expect(container.querySelector(".message-actions")).toBeNull();
			expect(screen.queryByRole("button", { name: "Copy message" })).toBeNull();
			expect(
				screen.queryByRole("button", { name: "Regenerate response" }),
			).toBeNull();
			expect(screen.queryByTestId("follow-up-chips")).toBeNull();
			expect(screen.queryByText("What about the guests?")).toBeNull();
			expect(screen.queryByTestId("message-provenance")).toBeNull();
			// Its words are drawn all the same.
			expect(await screen.findByText(FIRST_WORDS)).toBeInTheDocument();

			// The segment that ends its reply draws all four: nothing above is a
			// bubble that never had them.
			await rerender({ replyPlace: place() });
			expect(
				screen.getByRole("button", { name: "Copy message" }),
			).toBeInTheDocument();
			expect(
				screen.getByRole("button", { name: "Regenerate response" }),
			).toBeInTheDocument();
			expect(screen.getByTestId("follow-up-chips")).toBeInTheDocument();
			expect(screen.getByTestId("message-provenance")).toBeInTheDocument();
		});

		it("draws no depth chip on a continuation", async () => {
			const message = segment({
				id: "assistant-seg-2",
				renderKey: "assistant-seg-2",
				continuesMessageId: "assistant-seg-1",
				content: "",
				isStreaming: true,
				isThinkingStreaming: true,
				thinking: "Reasoning about the request.",
				depthMetadata: {
					requested: "thorough",
					appliedProfile: "maximum",
					fallback: false,
				},
			});
			const { container, rerender } = render(MessageBubble, {
				message,
				onRegenerate: vi.fn(),
				replyPlace: place({ continuesAbove: true }),
			});

			expect(screen.queryByTestId("reasoning-depth-indicator")).toBeNull();
			// It follows the segment above it: no gap of its own at the top.
			expect(rootOf().classList.contains("pt-0")).toBe(true);
			// The continuation still shows its thinking.
			expect(container.querySelector(".thinking-block")).not.toBeNull();

			// The reply's first segment shows the chip.
			await rerender({ replyPlace: place() });
			expect(screen.getByTestId("reasoning-depth-indicator")).toHaveTextContent(
				"Max reasoning depth",
			);
			expect(rootOf().classList.contains("pt-0")).toBe(false);

			// And a message that is in no reply's place at all is a plain message.
			await rerender({ replyPlace: undefined });
			expect(
				screen.getByTestId("reasoning-depth-indicator"),
			).toBeInTheDocument();
			expect(rootOf().classList.contains("pt-0")).toBe(false);
		});

		// Owner, 2026-11-05, after his first live test: the asking segment's Sources between its
		// folded line and the words that carry on "read as the reply ending" (it was Ruling 25).
		// A reply has one Sources panel, at its end, from every segment's evidence.
		describe("the reply's Sources", () => {
			const evidenceOf = (
				...titles: string[]
			): ChatMessage["evidenceSummary"] =>
				({
					structuredWebSearch: true,
					groups: [
						{
							sourceType: "web",
							label: "Web",
							reranked: false,
							items: titles.map((title) => ({
								id: `id-${title}`,
								title,
								url: `https://example.com/${title}`,
								sourceType: "web",
								status: "selected",
							})),
						},
					],
				}) as ChatMessage["evidenceSummary"];
			const sourcesButtons = () =>
				screen.queryAllByRole("button", { name: /Sources/i });

			it("draws none under a segment the reply goes on from, nor an evidence-loading line", () => {
				render(MessageBubble, {
					message: segment({
						evidenceSummary: evidenceOf("Pub"),
						evidencePending: true,
					}),
					replyPlace: place({ continuedBelow: true, drawsSources: false }),
				});

				expect(sourcesButtons()).toHaveLength(0);
				expect(screen.queryByText("Pub")).toBeNull();
				expect(
					screen.queryByText(chatDict.en["messageBubble.evidenceLoading"]),
				).toBeNull();
			});

			it("draws the whole reply's, merged, under the last segment", async () => {
				render(MessageBubble, {
					message: segment({
						id: "assistant-seg-2",
						renderKey: "assistant-seg-2",
						content: SECOND_WORDS,
						continuesMessageId: "assistant-seg-1",
						evidenceSummary: evidenceOf("Hotel"),
					}),
					isLast: true,
					replyPlace: place({
						continuesAbove: true,
						sources: evidenceOf("Pub", "Hotel"),
					}),
				});

				const buttons = sourcesButtons();
				expect(buttons).toHaveLength(1);
				await fireEvent.click(buttons[0]);
				expect(await screen.findByText("Pub")).toBeInTheDocument();
				expect(screen.getByText("Hotel")).toBeInTheDocument();
			});

			it("draws its own under a message that is in no reply's place", async () => {
				render(MessageBubble, {
					message: segment({ evidenceSummary: evidenceOf("Pub") }),
				});

				const buttons = sourcesButtons();
				expect(buttons).toHaveLength(1);
				await fireEvent.click(buttons[0]);
				expect(await screen.findByText("Pub")).toBeInTheDocument();
			});

			it("draws the asking segment's own while its question waits: it is the end of the reply so far", async () => {
				render(MessageBubble, {
					message: segment({ evidenceSummary: evidenceOf("Pub") }),
					askQuestion: asked(),
					replyPlace: place({
						continuedBelow: true,
						question: asked(),
						drawsSources: true,
					}),
				});

				expect(sourcesButtons()).toHaveLength(1);
				// ... below the card, as the card is placed after the write cards
				const card = screen.getByTestId("ask-card");
				expect(
					card.compareDocumentPosition(sourcesButtons()[0]) &
						Node.DOCUMENT_POSITION_FOLLOWING,
				).toBeTruthy();
			});
		});

		it("leaves the ask call out of the rail and draws the card last in the segment", () => {
			const message = segment({ thinkingSegments: [searchCall, askCall] });
			const question = asked();
			const { container } = render(MessageBubble, {
				message,
				conversationId: "conv-1",
				pendingWrites: [aWrite],
				replyPlace: place({ continuedBelow: true, question }),
				askQuestion: question,
			});

			// The rail has the step and not the ask: one step, so one entry in its summary.
			const summary = screen.getByTestId("tool-activity-summary");
			expect(summary.querySelectorAll(".summary-item")).toHaveLength(1);

			// The card follows the words and the write card, and nothing follows it.
			const card = screen.getByTestId("ask-card");
			const writes = screen.getByTestId("message-pending-writes");
			const prose = container.querySelector(".prose-container") as Element;
			expect(
				prose.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
			expect(
				writes.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
			expect(card.parentElement?.lastElementChild).toBe(card);
			expect(screen.getByRole("article", { name: "Alfy's question" })).toBe(
				card,
			);
			// It is the only copy of the question: no second line for it.
			expect(screen.queryByTestId("ask-folded")).toBeNull();
		});

		it("draws no rail at all for a segment whose only step is the ask", () => {
			const question = asked();
			const { container } = render(MessageBubble, {
				message: segment({ thinkingSegments: [askCall] }),
				replyPlace: place({ continuedBelow: true, question }),
				askQuestion: question,
			});

			expect(container.querySelector(".thinking-block")).toBeNull();
			expect(screen.queryByTestId("tool-activity-summary")).toBeNull();
			expect(screen.getByTestId("ask-card")).toBeInTheDocument();
		});

		it("draws the question as its folded line, after the write card, once it no longer waits", () => {
			const question = asked(answeredWithTheParty);
			render(MessageBubble, {
				message: segment({ thinkingSegments: [searchCall, askCall] }),
				conversationId: "conv-1",
				pendingWrites: [aWrite],
				replyPlace: place({ continuedBelow: true, question }),
				askQuestion: question,
			});

			const line = screen.getByTestId("ask-folded");
			expect(line).toHaveTextContent("Which way should we take it?");
			expect(line).toHaveTextContent("A party at home");
			expect(
				screen
					.getByTestId("message-pending-writes")
					.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
			expect(line.parentElement?.lastElementChild).toBe(line);
			// The card has folded into the line: it does not draw both.
			expect(screen.queryByTestId("ask-card")).toBeNull();
			expect(
				screen.queryByRole("article", { name: "Alfy's question" }),
			).toBeNull();
		});

		it("draws neither card nor line when the question's row is missing, as in a fork, and still leaves the call out of the rail", () => {
			const { container } = render(MessageBubble, {
				message: segment({ thinkingSegments: [askCall] }),
				replyPlace: place(),
				askQuestion: null,
			});

			expect(screen.queryByTestId("ask-card")).toBeNull();
			expect(screen.queryByTestId("ask-folded")).toBeNull();
			expect(container.querySelector(".thinking-block")).toBeNull();
			// Nothing waits, so the reply ends here with its buttons.
			expect(
				screen.getByRole("button", { name: "Copy message" }),
			).toBeInTheDocument();
		});

		it("draws the question under a segment that is still streaming, below its words", () => {
			const question = asked({ assistantMessageId: null });
			const { container } = render(MessageBubble, {
				message: segment({
					content: FIRST_WORDS,
					isStreaming: true,
					thinkingSegments: [askCall],
				}),
				replyPlace: place({ continuedBelow: true, question }),
				askQuestion: question,
			});

			const card = screen.getByTestId("ask-card");
			const prose = container.querySelector(".prose-container") as Element;
			expect(
				prose.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING,
			).toBeTruthy();
		});

		it("copies every segment's words from the reply's last segment", async () => {
			const writeText = vi.fn().mockResolvedValue(undefined);
			Object.defineProperty(navigator, "clipboard", {
				configurable: true,
				value: { writeText },
			});
			const copyText = `${FIRST_WORDS}\n\n${SECOND_WORDS}`;
			const message = segment({
				id: "assistant-seg-2",
				renderKey: "assistant-seg-2",
				content: SECOND_WORDS,
				continuesMessageId: "assistant-seg-1",
			});
			const { rerender } = render(MessageBubble, {
				message,
				isLast: true,
				replyPlace: place({ continuesAbove: true, copyText }),
			});

			await fireEvent.click(
				screen.getByRole("button", { name: "Copy message" }),
			);
			expect(writeText).toHaveBeenLastCalledWith(copyText);

			// A reply of one row has no text of the kind: Copy takes the row's own words.
			await rerender({ replyPlace: place() });
			await fireEvent.click(
				screen.getByRole("button", { name: "Copy message" }),
			);
			expect(writeText).toHaveBeenLastCalledWith(SECOND_WORDS);
		});

		// "Open as document" is on the last segment and keeps the whole reply, the words
		// Copy takes (owner's decision), so it is offered whenever the reply has words,
		// even when the last segment has none of its own, and not when no segment has.
		it("offers Open as document on a last segment with no words of its own, when the reply has words", async () => {
			const openAsDocumentLabel = chatDict.en["chat.artifacts.keepAsDocument"];
			const onKeepAsDocument = vi.fn().mockResolvedValue(undefined);
			// (a render key of its own: one equal to the id is a row not saved yet)
			const message = segment({
				id: "assistant-seg-2",
				renderKey: "render-seg-2",
				content: "   ",
				continuesMessageId: "assistant-seg-1",
			});
			const { rerender } = render(MessageBubble, {
				message,
				isLast: true,
				onKeepAsDocument,
				replyPlace: place({ continuesAbove: true, copyText: FIRST_WORDS }),
			});

			await fireEvent.click(
				screen.getByRole("button", { name: openAsDocumentLabel }),
			);
			expect(onKeepAsDocument).toHaveBeenCalledWith({
				messageId: "assistant-seg-2",
			});

			// No segment has any words: nothing to keep.
			await rerender({
				replyPlace: place({ continuesAbove: true, copyText: "" }),
			});
			expect(
				screen.queryByRole("button", { name: openAsDocumentLabel }),
			).not.toBeInTheDocument();
		});

		describe("the provenance line of a reply in segments", () => {
			const chosen = {
				skill: { id: "skill-1", displayName: "Contract review" },
				webSearch: true as const,
			};
			const webEvidence = {
				structuredWebSearch: true,
				groups: [
					{
						sourceType: "web",
						label: "Web",
						reranked: false,
						items: [{ id: "s1" }, { id: "s2" }, { id: "s3" }],
					},
				],
			} as ChatMessage["evidenceSummary"];
			// The resume turn runs without a prepared turn, so the last segment records
			// no choices of its own.
			const lastSegment = (overrides: Partial<ChatMessage> = {}) =>
				segment({
					id: "assistant-seg-2",
					renderKey: "assistant-seg-2",
					content: SECOND_WORDS,
					continuesMessageId: "assistant-seg-1",
					...overrides,
				});

			it("draws the choices the place carries, and the evidence and the Atlas profile of its own row", () => {
				render(MessageBubble, {
					message: lastSegment({ evidenceSummary: webEvidence }),
					atlasJobs: [buildAtlasJob({ profile: "in-depth" })],
					replyPlace: place({ continuesAbove: true, userIntent: chosen }),
				});

				const line = screen.getByTestId("message-provenance");
				expect(
					within(line).getByTestId("message-provenance-skill"),
				).toHaveTextContent("Contract review");
				// The count is the last row's own evidence.
				expect(
					within(line).getByTestId("message-provenance-web").textContent,
				).toContain(
					chatDict.en["messageProvenance.webSources"].replace("{count}", "3"),
				);
				expect(
					within(line).getByTestId("message-provenance-atlas").textContent,
				).toContain(chatDict.en["composerTools.atlasInDepth"]);
			});

			it("takes the choices of the place in place of the row's own, and the row's own when the place has none", async () => {
				const { rerender } = render(MessageBubble, {
					message: lastSegment({ userIntent: { webSearch: true } }),
					replyPlace: place({
						continuesAbove: true,
						userIntent: { skill: chosen.skill },
					}),
				});

				// The reply's choice, not the row's: a skill and no web search.
				const line = screen.getByTestId("message-provenance");
				expect(
					within(line).getByTestId("message-provenance-skill"),
				).toBeInTheDocument();
				expect(within(line).queryByTestId("message-provenance-web")).toBeNull();

				// A place that carries none leaves the row to say its own.
				await rerender({ replyPlace: place({ continuesAbove: true }) });
				const own = screen.getByTestId("message-provenance");
				expect(
					within(own).getByTestId("message-provenance-web"),
				).toBeInTheDocument();
				expect(
					within(own).queryByTestId("message-provenance-skill"),
				).toBeNull();
			});

			it("draws nothing when the segment is continued, whatever the place carries", () => {
				render(MessageBubble, {
					message: segment(),
					replyPlace: place({
						continuedBelow: true,
						userIntent: chosen,
					}),
				});

				expect(screen.queryByTestId("message-provenance")).toBeNull();
			});
		});

		describe("spacing between the segments of a reply", () => {
			const continuation = () =>
				segment({
					id: "assistant-seg-2",
					renderKey: "assistant-seg-2",
					continuesMessageId: "assistant-seg-1",
				});

			it("pulls a joined continuation up over the thread's gap, and takes the bottom padding off a segment joined to the next", async () => {
				const { rerender } = render(MessageBubble, {
					message: continuation(),
					replyPlace: place({ continuesAbove: true }),
					joinedAbove: true,
				});

				// `-mt-lg` cancels the area's `gap-lg` above it, `pt-0` is its own top padding.
				expect(rootOf()).toHaveClass("pt-0");
				expect(rootOf()).toHaveClass("-mt-lg");
				expect(rootOf()).not.toHaveClass("pb-0");

				// The segment above it is the one that gives up its bottom padding.
				await rerender({
					message: segment(),
					replyPlace: place({ continuedBelow: true }),
					joinedAbove: false,
					joinedBelow: true,
				});
				expect(rootOf()).toHaveClass("pb-0");
				expect(rootOf()).not.toHaveClass("-mt-lg");
				expect(rootOf()).not.toHaveClass("pt-0");

				// A segment in the middle of a reply is joined on both sides.
				await rerender({
					replyPlace: place({ continuesAbove: true, continuedBelow: true }),
					joinedAbove: true,
					joinedBelow: true,
				});
				expect(rootOf()).toHaveClass("pt-0");
				expect(rootOf()).toHaveClass("-mt-lg");
				expect(rootOf()).toHaveClass("pb-0");
			});

			it("keeps the normal spacing of a segment the area did not join, bar the top padding of a continuation", async () => {
				// Something else is drawn between this continuation and the segment above:
				// a negative margin would pull that up with it, so there is none.
				const { rerender } = render(MessageBubble, {
					message: continuation(),
					replyPlace: place({ continuesAbove: true }),
					joinedAbove: false,
				});

				expect(rootOf()).toHaveClass("pt-0");
				expect(rootOf()).not.toHaveClass("-mt-lg");
				expect(rootOf()).toHaveClass("py-md");

				await rerender({
					message: segment(),
					replyPlace: place({ continuedBelow: true }),
					joinedBelow: false,
				});
				expect(rootOf()).not.toHaveClass("pb-0");
				expect(rootOf()).toHaveClass("py-md");
			});

			it("leaves a message that is no part of a reply in segments with its plain spacing", () => {
				render(MessageBubble, { message: segment(), replyPlace: place() });

				for (const spacing of ["pt-0", "-mt-lg", "pb-0"]) {
					expect(rootOf()).not.toHaveClass(spacing);
				}
				expect(rootOf()).toHaveClass("py-md");
			});
		});

		describe("the card in the segment", () => {
			async function renderWaitingCard(
				props: Partial<ComponentProps<typeof MessageBubble>> = {},
				question = asked(),
			) {
				vi.useFakeTimers();
				const onAnswerQuestion = vi.fn();
				const view = render(MessageBubble, {
					message: segment({ thinkingSegments: [askCall] }),
					replyPlace: place({ continuedBelow: true, question }),
					askQuestion: question,
					onAnswerQuestion,
					...props,
				});
				// The card keeps its answers off for a moment after it appears.
				await vi.advanceTimersByTimeAsync(400);
				return { onAnswerQuestion, ...view };
			}

			it("hands the answer to the page with the question's id", async () => {
				const { onAnswerQuestion } = await renderWaitingCard();

				await fireEvent.click(answerBy("A party at home"));

				expect(onAnswerQuestion).toHaveBeenCalledTimes(1);
				expect(onAnswerQuestion).toHaveBeenCalledWith("q-1", {
					kind: "answered",
					answers: [{ picked: [0], ownWords: null }],
				});
			});

			it("stays answerable while the chat is read-only, as a card should while a question waits", async () => {
				const { onAnswerQuestion } = await renderWaitingCard({
					readOnly: true,
				});

				// The message is read-only, the card is not.
				await fireEvent.click(
					screen.getByRole("button", { name: "Decide for me" }),
				);

				expect(onAnswerQuestion).toHaveBeenCalledWith("q-1", {
					kind: "left_to_alfy",
				});
			});

			it("hands the card the page's busy and failed flags", async () => {
				const { rerender } = await renderWaitingCard();
				expect(
					screen
						.getAllByTestId("ask-option")
						.every((option) => !(option as HTMLButtonElement).disabled),
				).toBe(true);

				await rerender({ askState: { busy: true } });
				expect(
					screen
						.getAllByTestId("ask-option")
						.every((option) => (option as HTMLButtonElement).disabled),
				).toBe(true);
				expect(
					screen.getByRole("button", { name: "Decide for me" }),
				).toBeDisabled();

				await rerender({ askState: { busy: false, failed: true } });
				expect(screen.getByTestId("ask-error")).toHaveTextContent(
					"Couldn't send your answer. Try again.",
				);
				expect(
					screen.getByRole("button", { name: "Decide for me" }),
				).toBeEnabled();

				await rerender({ askState: undefined });
				expect(screen.queryByTestId("ask-error")).toBeNull();
			});

			it("starts a new card for another question", async () => {
				const { rerender } = await renderWaitingCard();
				const before = screen.getByTestId("ask-card");

				await rerender({
					askQuestion: asked({ id: "q-2", toolCallId: "call-ask-2" }),
				});

				expect(screen.getByTestId("ask-card")).not.toBe(before);
			});
		});
	});
});

// ── User-message timestamps ──────────────────────────────────────────
// The two labels on a user bubble used to be assembled by hand from a day
// number and an `en-GB` month name, which gave a Hungarian reader "17 Sept"
// where Hungarian writes "szept. 17." — the order is part of the date, not
// decoration around it. They now go through Intl with the interface
// language.
//
// The English half of that is a refactor and MUST NOT move a single
// character: this is the timestamp on every message the user has ever sent.
// A fixed date in the past (never "today", which takes the clock branch).
describe("MessageBubble user timestamp", () => {
	const SENT_AT = new Date(2024, 2, 5, 14, 52).getTime();

	function renderUserMessage() {
		const message: ChatMessage = {
			id: "user-timestamped",
			renderKey: "user-timestamped",
			role: "user",
			content: "Hello",
			timestamp: SENT_AT,
		};
		return render(MessageBubble, { message });
	}

	afterEach(() => {
		uiLanguage.set("en");
	});

	it("writes the English label exactly as the hand-built one did", () => {
		// Pinned as literals, not recomputed: a test that rebuilds the string
		// with the same Intl call it is checking would agree with any change.
		uiLanguage.set("en");
		const { container } = renderUserMessage();

		expect(container.querySelector(".timestamp-label")?.textContent).toBe(
			"5 Mar",
		);
		expect(container.querySelector(".timestamp-tooltip")?.textContent).toBe(
			"5 March 2024, 14:52",
		);
	});

	it("puts the Hungarian date in Hungarian order", () => {
		// Month before day, each with the full stop Hungarian writes after it,
		// and the year leading the long form — none of which survives
		// "{day} {month}".
		uiLanguage.set("hu");
		const { container } = renderUserMessage();

		expect(container.querySelector(".timestamp-label")?.textContent).toBe(
			"márc. 5.",
		);
		expect(container.querySelector(".timestamp-tooltip")?.textContent).toBe(
			"2024. március 5., 14:52",
		);
	});

	it("keeps the clock hand-built and 24-hour in both languages", () => {
		// Today's messages show HH:MM and nothing else; both locales are
		// 24-hour, so this half is deliberately not handed to Intl.
		for (const language of ["en", "hu"] as const) {
			cleanup();
			uiLanguage.set(language);
			const message: ChatMessage = {
				id: `user-today-${language}`,
				renderKey: `user-today-${language}`,
				role: "user",
				content: "Hello",
				timestamp: new Date().setHours(9, 4, 0, 0),
			};
			const { container } = render(MessageBubble, { message });
			expect(
				container.querySelector(".timestamp-label")?.textContent,
				language,
			).toBe("09:04");
		}
	});
});

describe("MessageBubble: what the reply may show of the web is what its own tools returned", () => {
	// docs/plans/exfil-channels: a picture or a favicon is requested on a reply's behalf
	// only for an address a tool of the same message returned. The bubble derives that
	// from the message's segments and hands it to the renderer.
	const THUMB = "https://saved-thumbnails.example/previews/pet";

	function catSearch(): NonNullable<ChatMessage["thinkingSegments"]>[number] {
		return {
			type: "tool_call",
			name: "image_search",
			input: { query: "cat" },
			status: "done",
			candidates: [
				{
					id: "c0",
					title: "A cat",
					url: "https://example.com/cat.jpg",
					sourceType: "web",
					metadata: { thumbnail: THUMB },
				},
			],
		};
	}

	function reply(overrides: Partial<ChatMessage> = {}): ChatMessage {
		return {
			id: "assistant-pictures",
			renderKey: "assistant-pictures",
			role: "assistant",
			content: "Here it is: ![A cat](https://example.com/cat.jpg)",
			timestamp: Date.now(),
			...overrides,
		};
	}

	/** The options the renderer's last call was given. */
	function lastOptions(): Record<string, unknown> {
		const calls = markdownLoaderMock.renderMarkdown.mock.calls as unknown as [
			string,
			boolean,
			Record<string, unknown>,
		][];
		return calls[calls.length - 1][2];
	}

	beforeEach(() => {
		markdownLoaderMock.renderMarkdown.mockClear();
	});

	it("passes the pictures and hosts its tool calls returned to the renderer", async () => {
		render(MessageBubble, {
			message: reply({ thinkingSegments: [catSearch()] }),
		});

		await waitFor(() =>
			expect(markdownLoaderMock.renderMarkdown).toHaveBeenCalled(),
		);
		expect(lastOptions().toolImages).toEqual([
			{
				url: "https://example.com/cat.jpg",
				thumbnail: "https://example.com/cat.jpg",
				savedThumbnailUrl: THUMB,
			},
		]);
		expect([...(lastOptions().toolSourceHosts as Set<string>)]).toEqual([
			"example.com",
		]);
	});

	it("passes nothing when no tool returned anything", async () => {
		render(MessageBubble, { message: reply() });

		await waitFor(() =>
			expect(markdownLoaderMock.renderMarkdown).toHaveBeenCalled(),
		);
		expect(lastOptions().toolImages).toBeUndefined();
		expect(lastOptions().toolSourceHosts).toBeUndefined();
	});

	it("keeps handing over the same results while a reply streams and its segments are refreshed", async () => {
		const first = reply({
			content: "Here it",
			isStreaming: true,
			thinkingSegments: [catSearch()],
		});
		const { rerender } = render(MessageBubble, { message: first });
		await waitFor(() =>
			expect(markdownLoaderMock.renderMarkdown).toHaveBeenCalled(),
		);
		const before = lastOptions();

		// The next token, and a refreshed copy of the message: a new segment array with
		// the same results in it.
		markdownLoaderMock.renderMarkdown.mockClear();
		await rerender({
			message: {
				...first,
				content: "Here it is: ![A cat](https://example.com/cat.jpg)",
				thinkingSegments: [catSearch()],
			},
		});
		await waitFor(() =>
			expect(markdownLoaderMock.renderMarkdown).toHaveBeenCalled(),
		);

		// The very same arrays and set: the renderer sees no change, so draws no block again.
		expect(lastOptions().toolImages).toBe(before.toolImages);
		expect(lastOptions().toolSourceHosts).toBe(before.toolSourceHosts);
	});

	it("hands over new results when a tool returns something new", async () => {
		const first = reply({ isStreaming: true, thinkingSegments: [] });
		const { rerender } = render(MessageBubble, { message: first });
		await waitFor(() =>
			expect(markdownLoaderMock.renderMarkdown).toHaveBeenCalled(),
		);
		expect(lastOptions().toolImages).toBeUndefined();

		markdownLoaderMock.renderMarkdown.mockClear();
		await rerender({
			message: { ...first, thinkingSegments: [catSearch()] },
		});
		await waitFor(() =>
			expect(markdownLoaderMock.renderMarkdown).toHaveBeenCalled(),
		);
		expect(lastOptions().toolImages).toEqual([
			{
				url: "https://example.com/cat.jpg",
				thumbnail: "https://example.com/cat.jpg",
				savedThumbnailUrl: THUMB,
			},
		]);
	});
});

// Plan 2b T5 — a sent message's pictures: each card picture a numbered
// thumbnail, the uploaded photos under their numbers too.
describe("MessageBubble pictures the message carried", () => {
	function userMessage(overrides: Partial<ChatMessage> = {}): ChatMessage {
		return {
			id: "user-pics",
			renderKey: "user-pics",
			role: "user",
			content: "Blend them",
			timestamp: Date.now(),
			...overrides,
		};
	}

	beforeEach(() => {
		uiLanguage.set("en");
	});

	it("shows each card picture as a numbered thumbnail from the picture route", () => {
		render(MessageBubble, {
			conversationId: "conv-1",
			message: userMessage({
				pictures: {
					refs: [
						{ imageFileId: "f2", number: 2, name: "Blue mug" },
						{ imageFileId: "f1", number: 1, name: "Red rug" },
					],
					open: null,
					marks: null,
				},
			}),
		});
		const chips = screen.getAllByTestId("message-picture-chip");
		expect(chips).toHaveLength(2);
		expect(
			within(chips[0]).getByTestId("composer-chip-number"),
		).toHaveTextContent("1");
		expect(
			within(chips[1]).getByTestId("composer-chip-number"),
		).toHaveTextContent("2");
		expect(screen.getByLabelText("Picture 1: Red rug")).toBeTruthy();
		const thumb = chips[0].querySelector("img") as HTMLImageElement;
		expect(thumb.getAttribute("src")).toBe(
			"/api/images/files/f1?variant=thumb&conversationId=conv-1",
		);
		expect(chips[0].dataset.chipSize).toBe("message");
	});

	it("numbers an uploaded photo under the number the server gave it", () => {
		render(MessageBubble, {
			message: userMessage({
				attachments: [
					{
						id: "att-1",
						artifactId: "photo-1",
						name: "rug.jpg",
						type: "source_document",
						mimeType: "image/jpeg",
						sizeBytes: 100,
						conversationId: "conv-1",
						createdAt: Date.now(),
					},
				] as ChatMessage["attachments"],
				pictures: {
					refs: [{ imageFileId: "f1", number: 2, name: "Red rug" }],
					uploads: [{ artifactId: "photo-1", number: 1 }],
					open: null,
					marks: null,
				},
			}),
		});
		const photo = screen.getByTestId("message-attachment-chip");
		expect(within(photo).getByTestId("composer-chip-number")).toHaveTextContent(
			"1",
		);
		expect(screen.getByLabelText("Picture 2: Red rug")).toBeTruthy();
	});

	it("draws no picture chips for a message that carried none", () => {
		render(MessageBubble, { message: userMessage() });
		expect(screen.queryByTestId("message-picture-chip")).toBeNull();
	});

	it("draws the pictures in number order, a card picture added first before the photo", () => {
		render(MessageBubble, {
			message: userMessage({
				attachments: [
					{
						id: "att-1",
						artifactId: "photo-1",
						name: "rug.jpg",
						type: "source_document",
						mimeType: "image/jpeg",
						sizeBytes: 100,
						conversationId: "conv-1",
						createdAt: Date.now(),
					},
				] as ChatMessage["attachments"],
				pictures: {
					refs: [{ imageFileId: "f1", number: 1, name: "Red rug" }],
					uploads: [{ artifactId: "photo-1", number: 2 }],
					open: null,
					marks: null,
				},
			}),
		});
		const numbers = screen
			.getAllByTestId("composer-chip-number")
			.map((node) => node.textContent);
		expect(numbers).toEqual(["1", "2"]);
	});
});

// The owner's live test of "Ask me first" (2026-11-05): the continued reply said a
// sentence, then searched the web, and the search never showed as a live row. The
// rail folded into its muted summary the moment the sentence had text, because
// "text has started" was taken for "the thinking is over", with the search still
// running. A call that is running is the turn at work.
describe("the rail while a tool call runs after the reply has begun", () => {
	const SENTENCE = "A party at home it is.";
	const running = {
		type: "tool_call",
		callId: "call-search",
		name: "research_web",
		input: { query: "venues for 30 guests" },
		status: "running",
	} as const;
	const done = {
		...running,
		status: "done",
		outputSummary: "Reviewed 10 sources",
	} as const;

	function continued(overrides: Partial<ChatMessage>): ChatMessage {
		return {
			id: "assistant-seg-2",
			renderKey: "assistant-seg-2",
			role: "assistant",
			content: SENTENCE,
			timestamp: Date.now(),
			isStreaming: true,
			isThinkingStreaming: false,
			continuesMessageId: "assistant-seg-1",
			...overrides,
		};
	}

	const place: ReplyPlace = {
		firstMessageId: "assistant-seg-1",
		segmentIds: ["assistant-seg-1", "assistant-seg-2"],
		continuesAbove: true,
		continuedBelow: false,
		question: null,
		copyText: null,
		userIntent: null,
		drawsSources: true,
		sources: null,
	};

	beforeEach(() => {
		uiLanguage.set("en");
	});

	afterEach(() => {
		cleanup();
	});

	it("keeps the search a live row, and the label on Thinking, while it runs", () => {
		const { container } = render(MessageBubble, {
			message: continued({
				thinkingSegments: [
					{ type: "text", content: "Reasoning about the request." },
					running,
				],
			}),
			isLast: true,
			replyPlace: place,
		});

		expect(
			container.querySelector('[data-testid="tool-activity-stack"]'),
		).not.toBeNull();
		expect(
			container.querySelector('[data-testid="tool-activity-summary"]'),
		).toBeNull();
		expect(container.querySelector(".thinking-label")?.textContent).not.toMatch(
			/Thought/,
		);
	});

	it("folds the rail once the call is over and the reply goes on", () => {
		const { container } = render(MessageBubble, {
			message: continued({
				thinkingSegments: [
					{ type: "text", content: "Reasoning about the request." },
					done,
				],
			}),
			isLast: true,
			replyPlace: place,
		});

		expect(
			container.querySelector('[data-testid="tool-activity-stack"]'),
		).toBeNull();
		expect(
			container.querySelector('[data-testid="tool-activity-summary"]'),
		).not.toBeNull();
	});

	it("folds a saved reply whose last call was left running, since nothing runs any more", () => {
		const { container } = render(MessageBubble, {
			message: continued({
				isStreaming: false,
				thinkingSegments: [running],
			}),
			isLast: true,
			replyPlace: place,
		});

		expect(
			container.querySelector('[data-testid="tool-activity-stack"]'),
		).toBeNull();
		expect(container.querySelector(".thinking-label")?.textContent).toMatch(
			/Thought/,
		);
	});
});

describe("MessageBubble: read aloud", () => {
	const reply = (overrides: Partial<ChatMessage> = {}): ChatMessage => ({
		id: "assistant-read-1",
		renderKey: "assistant-read-1",
		role: "assistant",
		content: "The bread rises in about an hour.",
		timestamp: Date.now(),
		isStreaming: false,
		isThinkingStreaming: false,
		...overrides,
	});

	afterEach(() => {
		setReadAloudAvailable(false);
		setReadAloudView(idleReadAloudView);
	});

	it("shows the speaker after Copy only on a finished reply when read aloud is on", async () => {
		const off = render(MessageBubble, {
			message: reply(),
			conversationId: "c1",
		});
		expect(
			off.container.querySelector("[data-testid='read-aloud-speaker']"),
		).toBeNull();
		off.unmount();

		setReadAloudAvailable(true);
		const on = render(MessageBubble, {
			message: reply(),
			conversationId: "c1",
		});
		const speaker = on.container.querySelector(
			"[data-testid='read-aloud-speaker']",
		);
		const copy = screen.getByRole("button", { name: "Copy message" });
		expect(speaker?.getAttribute("aria-label")).toBe("Read aloud");
		expect(
			copy.compareDocumentPosition(speaker as Node) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		on.unmount();

		const streaming = render(MessageBubble, {
			message: reply({ isStreaming: true }),
			conversationId: "c1",
		});
		expect(
			streaming.container.querySelector("[data-testid='read-aloud-speaker']"),
		).toBeNull();
		streaming.unmount();

		const person = render(MessageBubble, {
			message: reply({ id: "user-1", renderKey: "user-1", role: "user" }),
			conversationId: "c1",
		});
		expect(
			person.container.querySelector("[data-testid='read-aloud-speaker']"),
		).toBeNull();
	});

	it("a reply drawn in segments reads from its last segment with every segment's id", async () => {
		setReadAloudAvailable(true);
		const start = vi
			.spyOn(getReadAloud(), "start")
			.mockImplementation(() => {});
		const place = (overrides: Partial<ReplyPlace>): ReplyPlace => ({
			firstMessageId: "seg-1",
			segmentIds: ["seg-1", "seg-2"],
			continuesAbove: false,
			continuedBelow: false,
			question: null,
			copyText: null,
			userIntent: null,
			drawsSources: true,
			sources: null,
			...overrides,
		});
		const first = render(MessageBubble, {
			message: reply({ id: "seg-1", renderKey: "seg-1" }),
			conversationId: "c1",
			replyPlace: place({ continuedBelow: true, drawsSources: false }),
		});
		expect(
			first.container.querySelector("[data-testid='read-aloud-speaker']"),
		).toBeNull();
		const last = render(MessageBubble, {
			message: reply({
				id: "seg-2",
				renderKey: "seg-2",
				continuesMessageId: "seg-1",
			}),
			conversationId: "c1",
			replyPlace: place({ continuesAbove: true, copyText: "One.\n\nTwo." }),
		});
		await fireEvent.click(
			last.container.querySelector(
				"[data-testid='read-aloud-speaker']",
			) as HTMLElement,
		);
		expect(start).toHaveBeenCalledWith({
			kind: "reply",
			conversationId: "c1",
			messageId: "seg-2",
			segmentIds: ["seg-1", "seg-2"],
		});
		start.mockRestore();
	});

	it("names its reply's segments on the row, for Read from here, once the reply is finished", () => {
		const finished = render(MessageBubble, {
			message: reply({ id: "seg-2", renderKey: "seg-2" }),
			conversationId: "c1",
			replyPlace: {
				firstMessageId: "seg-1",
				segmentIds: ["seg-1", "seg-2"],
				continuesAbove: true,
				continuedBelow: false,
				question: null,
				copyText: null,
				userIntent: null,
				drawsSources: true,
				sources: null,
			},
		});
		expect(
			finished.container
				.querySelector("[data-message-id='seg-2']")
				?.getAttribute("data-read-aloud-segments"),
		).toBe("seg-1 seg-2");
		finished.unmount();
		const streaming = render(MessageBubble, {
			message: reply({ isStreaming: true }),
			conversationId: "c1",
		});
		expect(
			streaming.container.querySelector("[data-read-aloud-segments]"),
		).toBeNull();
		streaming.unmount();
		const person = render(MessageBubble, {
			message: reply({ id: "user-2", renderKey: "user-2", role: "user" }),
			conversationId: "c1",
		});
		expect(
			person.container.querySelector("[data-read-aloud-segments]"),
		).toBeNull();
	});

	it("keeps the action row shown while its reply is read", async () => {
		setReadAloudAvailable(true);
		const { container } = render(MessageBubble, {
			message: reply(),
			conversationId: "c1",
		});
		const actions = container.querySelector(".message-actions") as HTMLElement;
		expect(actions.hasAttribute("data-pinned")).toBe(false);
		setReadAloudView({
			...idleReadAloudView,
			status: "playing",
			key: "assistant-read-1",
			segmentIds: ["assistant-read-1"],
		});
		await waitFor(() => expect(actions.hasAttribute("data-pinned")).toBe(true));
		setReadAloudView(idleReadAloudView);
		await waitFor(() =>
			expect(actions.hasAttribute("data-pinned")).toBe(false),
		);
	});
});
