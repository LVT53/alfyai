// @vitest-environment jsdom
// @always-run: reads MessageArea.svelte, MessageAreaAskHarness.test.svelte to check stylesheet rules
import { readFileSync } from "node:fs";
import { fireEvent, render, waitFor, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AtlasJobCard } from "$lib/server/services/atlas/public-types";
import type { PendingWrite } from "$lib/server/services/connections/pending-write-dto";
import type { FileProductionJob } from "$lib/server/services/file-production/types";
import type { ChatMessage } from "$lib/server/services/messages-types";
import type { AskQuestion, AskQuestionDto } from "$lib/shared/ask-user";
import { uiLanguage } from "$lib/stores/settings";
import { requestThreadFocus } from "$lib/stores/thread-focus";
import {
	card as pictureCard,
	take as pictureTake,
} from "../artifacts/image/image-card-fixtures.test-helpers";
import MessageArea from "./MessageArea.svelte";
import MessageAreaAskHarness from "./MessageAreaAskHarness.test.svelte";
import { MESSAGE_JUMP_GAP_PX } from "./message-jump-offset";
import { THREAD_END_CARD_INSET_PX } from "./thread-end-target";

vi.mock("$lib/utils/markdown-loader", () => ({
	collectSourceReferenceCandidates: async () => [],
	prepareCodeHighlighting: async () => undefined,
	parseMarkdownBlocks: async (content: string) =>
		content.trim() ? [{ kind: "html", raw: content }] : [],
	renderCodeBlock: async (content: string) =>
		`<pre><code>${content}</code></pre>`,
	renderHighlightedText: async (content: string) => content,
	renderInlineMarkdown: async (content: string) => content,
	renderMarkdown: async (content: string) =>
		content.replace(/\*\*(.*?)\*\*/g, "$1"),
}));

Object.defineProperty(window, "matchMedia", {
	writable: true,
	value: (query: string) => ({
		matches: false,
		media: query,
		onchange: null,
		addListener: () => undefined,
		removeListener: () => undefined,
		addEventListener: () => undefined,
		removeEventListener: () => undefined,
		dispatchEvent: () => false,
	}),
});

// The Chat Scroller measures the message area, which jsdom never lays out. A
// test sets `surfaceWidth` before it renders: 800 and up draws the ruler,
// anything narrower the capsule, and 0 (the default) means "not measured yet",
// which draws neither.
let surfaceWidth = 0;
Object.defineProperty(HTMLElement.prototype, "clientWidth", {
	configurable: true,
	get(this: HTMLElement) {
		return this.classList.contains("message-area-surface") ? surfaceWidth : 0;
	},
});

/** Which tick of the ruler the orange mark sits on. */
function needleOf(container: HTMLElement): number {
	const style =
		container
			.querySelector('[data-testid="jump-rail-needle"]')
			?.parentElement?.getAttribute("style") ?? "";
	return Number(/--needle:\s*(\d+)/.exec(style)?.[1]);
}

Object.defineProperty(HTMLElement.prototype, "animate", {
	writable: true,
	value: () => ({
		finished: Promise.resolve(),
		cancel: () => undefined,
		finish: () => undefined,
	}),
});

describe("MessageArea", () => {
	beforeEach(() => {
		surfaceWidth = 0;
		vi.spyOn(window, "requestAnimationFrame").mockImplementation(
			(callback: FrameRequestCallback) => {
				callback(0);
				return 1;
			},
		);
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("hands the measured composer height to its live-end clearance through terminal growth", async () => {
		const messages: ChatMessage[] = [
			{
				id: "latest-user",
				role: "user",
				content: "Edited request",
				timestamp: 1,
			},
			{ id: "failed", role: "assistant", content: "", timestamp: 2 },
		];
		const view = render(MessageArea, {
			messages,
			conversationId: "clearance",
		});
		const surface = view.container.querySelector<HTMLElement>(
			".message-area-surface",
		);
		const clearance =
			view.container.querySelector<HTMLElement>(".scroll-clearance");
		if (!surface || !clearance) throw new Error("Missing live-end clearance");
		// The stylesheet sizes the spacer from the one property the surface carries
		// (the jump button and the scroller read it too), and the spacer holds no
		// size of its own, so an old height can never be left behind on it.
		const measured = () =>
			surface.style.getPropertyValue("--composer-layer-height");
		// Browser evidence: terminal status and Retry alert increase the measured
		// composer from 165.59 to 277.91px. Its overlay must not cover actions.
		// No measurement leaves the property unset, and the stylesheet's fallback
		// stands in; a later missing measurement must remove it again instead of
		// retaining an old height.
		expect(measured()).toBe("");
		expect(clearance.getAttribute("style")).toBeNull();
		await view.rerender({
			messages,
			conversationId: "clearance",
			composerHeight: 165.59375,
		});
		expect(measured()).toBe("165.59375px");
		await view.rerender({
			messages,
			conversationId: "clearance",
			composerHeight: 277.90625,
		});
		expect(measured()).toBe("277.90625px");
		await view.rerender({
			messages,
			conversationId: "clearance",
			composerHeight: 180,
		});
		expect(measured()).toBe("180px");
		await view.rerender({
			messages,
			conversationId: "clearance",
			composerHeight: 0,
		});
		expect(measured()).toBe("");
		expect(clearance.getAttribute("style")).toBeNull();
	});

	it("keeps the last row one step above the composer, not a composer's worth of empty space", () => {
		const source = readFileSync(
			`${process.cwd()}/src/lib/components/chat/MessageArea.svelte`,
			"utf-8",
		);
		const rule = (selector: string) =>
			source.match(
				new RegExp(`\\n\\t${selector} \\{([\\s\\S]*?)\\n\\t\\}`),
			)?.[1] ?? "";
		// The spacer is the measured composer layer and one step of space, with the
		// height of an idle composer until it is measured. It was a fixed 10.5rem
		// for the old composer, which left about 100px of nothing above the new one.
		const clearance = rule("\\.scroll-clearance");
		expect(clearance).toMatch(
			/height:\s*calc\(var\(--composer-layer-height,\s*[\d.]+rem\)\s*\+\s*var\(--space-md\)\)/,
		);
		expect(clearance).not.toMatch(/10\.5rem|min-height/);
		// The thread spaces its rows with `gap-lg`: the spacer takes that gap back, so
		// the step is the whole space. Both name the same token.
		expect(source).toMatch(/class="thread-content [^"]*\bgap-lg\b/);
		expect(clearance).toMatch(
			/margin-block-start:\s*calc\(-1 \* var\(--space-lg\)\)/,
		);
		// The page padding after the spacer is off at every width, not on a phone only.
		expect(rule("\\.thread-content:has\\(> \\.scroll-clearance\\)")).toMatch(
			/padding-block-end:\s*0/,
		);
		expect(source).not.toContain("--scroll-clearance-base");
	});

	function makeFileProductionJob(
		assistantMessageId: string | null,
		overrides: Partial<FileProductionJob> = {},
	): FileProductionJob {
		const now = Date.now();
		return {
			id: overrides.id ?? `job-${assistantMessageId}`,
			conversationId: "conv-1",
			assistantMessageId,
			title: overrides.title ?? "Report",
			status: overrides.status ?? "succeeded",
			stage: overrides.stage ?? null,
			createdAt: overrides.createdAt ?? now,
			updatedAt: overrides.updatedAt ?? now,
			warnings: overrides.warnings ?? [],
			dismissed: overrides.dismissed ?? false,
			error: overrides.error ?? null,
			files: overrides.files ?? [
				{
					id: "file-1",
					filename: "report.pdf",
					mimeType: "application/pdf",
					sizeBytes: 2048,
					downloadUrl: "/api/chat/files/file-1/download",
					previewUrl: "/api/chat/files/file-1/preview",
				},
			],
			sourceMode: overrides.sourceMode ?? null,
		};
	}

	function makeAtlasJob(
		assistantMessageId: string | null,
		overrides: Partial<AtlasJobCard> = {},
	): AtlasJobCard {
		const now = Date.now();
		return {
			id: overrides.id ?? `atlas-${assistantMessageId ?? "unassigned"}`,
			conversationId: "conv-1",
			assistantMessageId,
			action: overrides.action ?? "create",
			parentAtlasJobId: overrides.parentAtlasJobId ?? null,
			profile: overrides.profile ?? "overview",
			title: overrides.title ?? "Atlas report",
			status: overrides.status ?? "running",
			stage: overrides.stage ?? "search",
			progress: overrides.progress ?? {
				percent: 30,
				stage: "search",
				details: { queries: [] },
			},
			sourceCounts: overrides.sourceCounts ?? {
				local: 0,
				web: 4,
				accepted: 2,
				rejected: 1,
			},
			usage: overrides.usage ?? {
				inputTokens: 0,
				outputTokens: 0,
				totalTokens: 0,
				costUsdMicros: 0,
			},
			outputs: overrides.outputs ?? {
				fileProductionJobId: null,
				htmlChatGeneratedFileId: null,
				pdfChatGeneratedFileId: null,
				markdownChatGeneratedFileId: null,
			},
			error: overrides.error ?? null,
			createdAt: overrides.createdAt ?? now,
			updatedAt: overrides.updatedAt ?? now,
			completedAt: overrides.completedAt ?? null,
		};
	}

	it("preserves the expanded thinking block when a streaming placeholder id is replaced", async () => {
		const initialMessage: ChatMessage = {
			id: "temp-assistant-id",
			renderKey: "temp-assistant-id",
			role: "assistant",
			content: "Final answer",
			timestamp: Date.now(),
			thinking: "step one\nstep two",
			thinkingSegments: [{ type: "text", content: "step one\nstep two" }],
			isStreaming: true,
			isThinkingStreaming: false,
		};

		const { getByRole, getByText, rerender } = render(MessageArea, {
			messages: [initialMessage],
			conversationId: "conv-1",
			isThinkingActive: false,
		});

		await fireEvent.click(getByRole("button", { name: /Thought for 0s?/ }));
		expect(getByText(/step one\s+step two/)).toBeTruthy();

		await rerender({
			messages: [
				{
					...initialMessage,
					id: "persisted-assistant-id",
					renderKey: "temp-assistant-id",
					isStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
		});

		expect(getByText(/step one\s+step two/)).toBeTruthy();
	});

	it("shows a warm empty state with a headline and a quiet hint", () => {
		const { getByText, getByTestId, queryByText } = render(MessageArea, {
			messages: [],
			conversationId: "conv-1",
			isThinkingActive: false,
		});

		// LogoMark stays as the centerpiece (placed by Slice 13).
		expect(getByTestId("empty-state-logo")).toBeInTheDocument();
		// New warm headline + composer-pointing hint.
		expect(getByText("How can I help?")).toBeInTheDocument();
		expect(
			getByText("Type below to start the conversation."),
		).toBeInTheDocument();
		// The old generic empty-state copy is gone.
		expect(queryByText("Conversation Ready")).not.toBeInTheDocument();
		expect(
			queryByText("Your messages and generated files will appear here."),
		).not.toBeInTheDocument();
	});

	it("forwards assistant Skill Draft card actions with message and draft ids", async () => {
		const onSaveSkillDraft = vi.fn();
		const onDismissSkillDraft = vi.fn();
		const message: ChatMessage = {
			id: "assistant-1",
			role: "assistant",
			content: "I can make this reusable.",
			timestamp: Date.now(),
			skillDrafts: [
				{
					id: "draft-1",
					status: "proposed",
					displayName: "Meeting critic",
					description: "Review meeting notes.",
					instructions: "Find missing owners.",
					activationExamples: [],
					durationPolicy: "next_message",
					questionPolicy: "none",
					notesPolicy: "none",
					sourceScope: "selected_sources_only",
				},
			],
		};

		const { getByRole } = render(MessageArea, {
			messages: [message],
			conversationId: "conv-1",
			isThinkingActive: false,
			onSaveSkillDraft,
			onDismissSkillDraft,
		});

		await fireEvent.click(getByRole("button", { name: "Save private skill" }));
		await fireEvent.click(getByRole("button", { name: "Dismiss draft" }));

		expect(onSaveSkillDraft).toHaveBeenCalledWith({
			messageId: "assistant-1",
			draftId: "draft-1",
		});
		expect(onDismissSkillDraft).toHaveBeenCalledWith({
			messageId: "assistant-1",
			draftId: "draft-1",
		});
	});

	it("renders an import boundary marker between imported and new messages", () => {
		const messages: ChatMessage[] = [
			{
				id: "imported-user-1",
				role: "user",
				content: "Imported question",
				timestamp: Date.now(),
				importSource: "chatgpt",
			},
			{
				id: "imported-assistant-1",
				role: "assistant",
				content: "Imported answer",
				timestamp: Date.now(),
				importSource: "chatgpt",
			},
			{
				id: "new-user-1",
				role: "user",
				content: "New question",
				timestamp: Date.now(),
			},
			{
				id: "new-assistant-1",
				role: "assistant",
				content: "New answer",
				timestamp: Date.now(),
			},
		];

		const { getByLabelText, getByTestId, getByText, queryAllByTestId } = render(
			MessageArea,
			{
				messages,
				conversationId: "conv-1",
				isThinkingActive: false,
			},
		);

		expect(getByTestId("import-boundary-marker")).toBe(
			getByLabelText("Imported conversation boundary"),
		);
		expect(getByText("Imported from ChatGPT")).toBeInTheDocument();
		expect(queryAllByTestId("import-boundary-marker")).toHaveLength(1);
	});

	it("does not render an import boundary marker for non-imported conversations", () => {
		const messages: ChatMessage[] = [
			{
				id: "user-1",
				role: "user",
				content: "Question",
				timestamp: Date.now(),
			},
			{
				id: "assistant-1",
				role: "assistant",
				content: "Answer",
				timestamp: Date.now(),
			},
		];

		const { queryByTestId } = render(MessageArea, {
			messages,
			conversationId: "conv-1",
			isThinkingActive: false,
		});

		expect(queryByTestId("import-boundary-marker")).not.toBeInTheDocument();
	});

	it("renders a fork boundary marker after the copied fork point message", () => {
		const messages: ChatMessage[] = [
			{
				id: "fork-user-1",
				role: "user",
				content: "Original question",
				timestamp: Date.now(),
			},
			{
				id: "fork-assistant-1",
				role: "assistant",
				content: "Copied answer",
				timestamp: Date.now(),
			},
		];

		const { getByLabelText, getByRole, getByTestId, getByText } = render(
			MessageArea,
			{
				messages,
				conversationId: "fork-conv",
				isThinkingActive: false,
				forkOrigin: {
					forkConversationId: "fork-conv",
					sourceConversationId: "source-conv",
					sourceAssistantMessageId: "source-assistant-1",
					sourceConversationIdAvailable: true,
					sourceAssistantMessageIdAvailable: true,
					copiedForkPointMessageId: "fork-assistant-1",
					sourceTitle: "Source title",
					forkSequence: 1,
					createdAt: Date.now(),
				},
			},
		);

		expect(getByTestId("fork-boundary-marker")).toBe(
			getByLabelText("Conversation fork boundary"),
		);
		expect(getByText("Fork starts here")).toBeInTheDocument();
		const sourceLink = getByRole("link", {
			name: "Open source conversation Source title",
		});
		expect(sourceLink).toHaveTextContent("Copied from Source title");
		expect(sourceLink).toHaveAttribute(
			"href",
			"/chat/source-conv#message-source-assistant-1",
		);
	});

	it("moves the Chat Scroller's mark to the turn nearest the viewport center on scroll", async () => {
		surfaceWidth = 1200;
		const messages: ChatMessage[] = [];
		for (let i = 1; i <= 6; i += 1) {
			messages.push({
				id: `user-${i}`,
				role: "user",
				content: `Question ${i}`,
				timestamp: Date.now(),
			});
			messages.push({
				id: `assistant-${i}`,
				role: "assistant",
				content: `Answer ${i}`,
				timestamp: Date.now(),
			});
		}

		const farRect = {
			top: 5000,
			left: 0,
			bottom: 5040,
			right: 760,
			width: 760,
			height: 40,
			x: 0,
			y: 5000,
			toJSON: () => ({}),
		};
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				if (this.classList.contains("scroll-container")) {
					return {
						top: 0,
						left: 0,
						bottom: 600,
						right: 760,
						width: 760,
						height: 600,
						x: 0,
						y: 0,
						toJSON: () => ({}),
					};
				}
				if (this.getAttribute("data-message-id") === "assistant-3") {
					// Sits right at the scroll container's vertical center (300).
					return {
						top: 280,
						left: 0,
						bottom: 320,
						right: 760,
						width: 760,
						height: 40,
						x: 0,
						y: 280,
						toJSON: () => ({}),
					};
				}
				return farRect;
			},
		);

		const { container } = render(MessageArea, {
			messages,
			conversationId: "conv-scroll-tracking",
		});

		const scrollContainer = container.querySelector(
			".scroll-container",
		) as HTMLDivElement;
		await fireEvent.scroll(scrollContainer);

		await waitFor(() => {
			expect(
				container.querySelectorAll('[data-testid="jump-rail-tick"]'),
			).toHaveLength(6);
			// assistant-3 is the third turn (index 2), the third of six ticks.
			expect(needleOf(container)).toBe(2);
		});
	});

	it("pins the Chat Scroller's mark to the first/last turn at the scroll extremes", async () => {
		surfaceWidth = 1200;
		const messages: ChatMessage[] = [];
		for (let i = 1; i <= 6; i += 1) {
			messages.push({
				id: `user-${i}`,
				role: "user",
				content: `Question ${i}`,
				timestamp: Date.now(),
			});
			messages.push({
				id: `assistant-${i}`,
				role: "assistant",
				content: `Answer ${i}`,
				timestamp: Date.now(),
			});
		}

		const farRect = {
			top: 5000,
			left: 0,
			bottom: 5040,
			right: 760,
			width: 760,
			height: 40,
			x: 0,
			y: 5000,
			toJSON: () => ({}),
		};
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				if (this.classList.contains("scroll-container")) {
					return {
						top: 0,
						left: 0,
						bottom: 600,
						right: 760,
						width: 760,
						height: 600,
						x: 0,
						y: 0,
						toJSON: () => ({}),
					};
				}
				// assistant-3 claims to sit at the viewport's geometric center —
				// nearest-center alone would pick it even when fully scrolled to
				// an edge. The edge-pinning rule should win instead.
				if (this.getAttribute("data-message-id") === "assistant-3") {
					return {
						top: 280,
						left: 0,
						bottom: 320,
						right: 760,
						width: 760,
						height: 40,
						x: 0,
						y: 280,
						toJSON: () => ({}),
					};
				}
				return farRect;
			},
		);

		const { container } = render(MessageArea, {
			messages,
			conversationId: "conv-scroll-edges",
		});

		const scrollContainer = container.querySelector(
			".scroll-container",
		) as HTMLDivElement;
		Object.defineProperty(scrollContainer, "clientHeight", {
			configurable: true,
			value: 600,
		});
		Object.defineProperty(scrollContainer, "scrollHeight", {
			configurable: true,
			value: 3000,
		});

		scrollContainer.scrollTop = 0;
		await fireEvent.scroll(scrollContainer);
		await waitFor(() => {
			expect(needleOf(container)).toBe(0);
		});

		scrollContainer.scrollTop = 3000 - 600;
		await fireEvent.scroll(scrollContainer);
		await waitFor(() => {
			expect(needleOf(container)).toBe(5);
		});
	});

	it("smooth-scrolls to a message when its row in the Chat Scroller's list is chosen", async () => {
		surfaceWidth = 1200;
		const messages: ChatMessage[] = [];
		for (let i = 1; i <= 6; i += 1) {
			messages.push({
				id: `user-${i}`,
				role: "user",
				content: `Question ${i}`,
				timestamp: Date.now(),
			});
			messages.push({
				id: `assistant-${i}`,
				role: "assistant",
				content: `Answer ${i}`,
				timestamp: Date.now(),
			});
		}

		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				if (this.classList.contains("scroll-container")) {
					return {
						top: 0,
						left: 0,
						bottom: 600,
						right: 760,
						width: 760,
						height: 600,
						x: 0,
						y: 0,
						toJSON: () => ({}),
					};
				}
				if (this.getAttribute("data-message-id") === "assistant-2") {
					return {
						top: 900,
						left: 0,
						bottom: 940,
						right: 760,
						width: 760,
						height: 40,
						x: 0,
						y: 900,
						toJSON: () => ({}),
					};
				}
				return {
					top: 0,
					left: 0,
					bottom: 0,
					right: 0,
					width: 0,
					height: 0,
					x: 0,
					y: 0,
					toJSON: () => ({}),
				};
			},
		);

		const { container } = render(MessageArea, {
			messages,
			conversationId: "conv-smooth-scroll",
		});

		const scrollContainer = container.querySelector(
			".scroll-container",
		) as HTMLDivElement;
		// jsdom has no native scrollBy — stub it so the call can be observed.
		const scrollBySpy = vi.fn();
		scrollContainer.scrollBy = scrollBySpy;

		await fireEvent.click(
			container.querySelector('[data-testid="jump-rail-trigger"]') as Element,
		);
		const rows = container.querySelectorAll('[data-testid="jump-rail-row"]');
		await fireEvent.click(rows[1]);

		await waitFor(() => {
			expect(scrollBySpy).toHaveBeenCalledWith(
				expect.objectContaining({
					behavior: "smooth",
					// The reading area's top is 0 and the message's is 900: the
					// first line lands a fixed gap under it. Centring would have
					// asked for 900 - (600 - 40) / 2 = 620.
					top: 900 - MESSAGE_JUMP_GAP_PX,
				}),
			);
		});
	});

	it("aligns the fork boundary to the top of the chat viewport on initial fork open", async () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			function (this: HTMLElement) {
				const element = this as HTMLElement;
				if (element.classList.contains("scroll-container")) {
					return {
						top: 25,
						left: 0,
						bottom: 625,
						right: 760,
						width: 760,
						height: 600,
						x: 0,
						y: 25,
						toJSON: () => ({}),
					};
				}
				if (element.getAttribute("data-testid") === "fork-boundary-marker") {
					return {
						top: 225,
						left: 0,
						bottom: 255,
						right: 760,
						width: 760,
						height: 30,
						x: 0,
						y: 225,
						toJSON: () => ({}),
					};
				}
				return {
					top: 0,
					left: 0,
					bottom: 0,
					right: 0,
					width: 0,
					height: 0,
					x: 0,
					y: 0,
					toJSON: () => ({}),
				};
			},
		);
		const messages: ChatMessage[] = [
			{
				id: "fork-user-1",
				role: "user",
				content: "Original question",
				timestamp: Date.now(),
			},
			{
				id: "fork-assistant-1",
				role: "assistant",
				content: "Copied answer",
				timestamp: Date.now(),
			},
			{
				id: "fork-user-2",
				role: "user",
				content: "Fork-local follow-up",
				timestamp: Date.now(),
			},
		];

		const { container } = render(MessageArea, {
			messages,
			conversationId: "fork-conv",
			isThinkingActive: false,
			forkOrigin: {
				forkConversationId: "fork-conv",
				sourceConversationId: "source-conv",
				sourceAssistantMessageId: "source-assistant-1",
				sourceConversationIdAvailable: true,
				sourceAssistantMessageIdAvailable: true,
				copiedForkPointMessageId: "fork-assistant-1",
				sourceTitle: "Source title",
				forkSequence: 1,
				createdAt: Date.now(),
			},
		});

		const scrollContainer = container.querySelector(
			".scroll-container",
		) as HTMLDivElement;
		await waitFor(() => expect(scrollContainer.scrollTop).toBe(200));
	});

	it("renders a degraded fork boundary source when the source conversation is unavailable", () => {
		const messages: ChatMessage[] = [
			{
				id: "fork-assistant-1",
				role: "assistant",
				content: "Copied answer",
				timestamp: Date.now(),
			},
		];

		const { getByText, queryByRole } = render(MessageArea, {
			messages,
			conversationId: "fork-conv",
			isThinkingActive: false,
			forkOrigin: {
				forkConversationId: "fork-conv",
				sourceConversationId: "source-conv",
				sourceAssistantMessageId: "source-assistant-1",
				sourceConversationIdAvailable: false,
				sourceAssistantMessageIdAvailable: false,
				copiedForkPointMessageId: "fork-assistant-1",
				sourceTitle: "Deleted source title",
				forkSequence: 1,
				createdAt: Date.now(),
			},
		});

		expect(getByText("Copied from Deleted source title")).toBeInTheDocument();
		expect(getByText("Source conversation unavailable")).toBeInTheDocument();
		expect(
			queryByRole("link", { name: /Deleted source title/ }),
		).not.toBeInTheDocument();
	});

	it("renders fork boundary and origin markers with the same lineage row treatment", () => {
		const messages: ChatMessage[] = [
			{
				id: "fork-assistant-1",
				role: "assistant",
				content: "Copied answer",
				timestamp: Date.now(),
				sourceForks: {
					count: 1,
					forks: [
						{
							conversationId: "child-fork-1",
							title: "Child fork",
							forkSequence: 1,
							createdAt: Date.now(),
						},
					],
				},
			},
		];

		const { getByTestId } = render(MessageArea, {
			messages,
			conversationId: "fork-conv",
			isThinkingActive: false,
			forkOrigin: {
				forkConversationId: "fork-conv",
				sourceConversationId: "source-conv",
				sourceAssistantMessageId: "source-assistant-1",
				sourceConversationIdAvailable: true,
				sourceAssistantMessageIdAvailable: true,
				copiedForkPointMessageId: "fork-assistant-1",
				sourceTitle: "Source title",
				forkSequence: 1,
				createdAt: Date.now(),
			},
		});

		const boundaryMarker = getByTestId("fork-boundary-marker");
		const originMarker = getByTestId("fork-origin-marker");
		expect(boundaryMarker).toHaveClass("fork-boundary-marker");
		expect(originMarker).toHaveClass("fork-origin-marker");
		expect(
			boundaryMarker.querySelector(".fork-boundary-icon-chip"),
		).toBeTruthy();
		expect(originMarker.querySelector(".fork-origin-icon-chip")).toBeTruthy();
	});

	describe("context compression marker — C1 chip-divider", () => {
		function singleMessage(): ChatMessage[] {
			return [
				{
					id: "message-1",
					role: "assistant",
					content: "Earlier answer",
					timestamp: Date.now(),
				},
			];
		}

		it("renders the running state as a shimmering chip-divider with summary-in-progress copy", () => {
			const messages = singleMessage();
			const { getByTestId, getByText } = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				contextCompressionMarkers: [
					{
						id: "snap-running",
						trigger: "automatic",
						status: "running",
						sourceEndMessageId: "message-1",
						createdAt: Date.now(),
						updatedAt: Date.now(),
					},
				],
			});

			const marker = getByTestId("context-compression-marker-snap-running");
			expect(marker).toHaveClass("context-compression-chip");
			expect(marker).toHaveClass("context-compression-chip--running");
			// The indeterminate bar sweep element exists.
			expect(
				marker.querySelector(".context-compression-bar-sweep"),
			).toBeTruthy();
			expect(getByText("Summarizing earlier messages…")).toBeTruthy();
		});

		it("renders the valid state with the source count, saved tokens, and an icon-only toggle", () => {
			const messages = singleMessage();
			const { getByTestId, getByText, getByRole } = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				contextCompressionMarkers: [
					{
						id: "snap-valid",
						trigger: "automatic",
						status: "valid",
						sourceEndMessageId: "message-1",
						createdAt: Date.now(),
						updatedAt: Date.now(),
						sourceMessageCount: 12,
						sourceTokenEstimate: 1500,
						estimatedTokens: 200,
						summaryExcerpt:
							"You discussed Q3 revenue and generated a segment chart.",
					},
				],
			});

			const marker = getByTestId("context-compression-marker-snap-valid");
			expect(marker).toHaveClass("context-compression-chip");
			expect(marker).toHaveClass("context-compression-chip--valid");
			// The authoritive count and saved-token delta are rendered inside the label.
			expect(
				getByText("Summarized 12 earlier messages, saved 1,300 tokens."),
			).toBeTruthy();
			// Expand affordance present (icon-only — no visible label text) and
			// collapsed by default.
			const toggle = getByRole("button", { name: "Show what was kept" });
			expect(toggle).toBeTruthy();
			expect(toggle).not.toHaveTextContent("Show what was kept");
			expect(
				marker.querySelector(".context-compression-expand-panel"),
			).not.toBeTruthy();
		});

		it("expands the summary panel on click and shows the excerpt", async () => {
			const messages = singleMessage();
			const { getByTestId, getByText, getByRole, queryByText } = render(
				MessageArea,
				{
					messages,
					conversationId: "conv-1",
					contextCompressionMarkers: [
						{
							id: "snap-expand",
							trigger: "automatic",
							status: "valid",
							sourceEndMessageId: "message-1",
							createdAt: Date.now(),
							updatedAt: Date.now(),
							sourceMessageCount: 3,
							summaryExcerpt:
								"You discussed Q3 revenue ($4.2M) and a segment breakdown.",
						},
					],
				},
			);

			const marker = getByTestId("context-compression-marker-snap-expand");
			// Collapsed initially.
			expect(
				queryByText(
					"You discussed Q3 revenue ($4.2M) and a segment breakdown.",
				),
			).toBeNull();

			await fireEvent.click(
				getByRole("button", { name: "Show what was kept" }),
			);

			expect(
				marker.querySelector(".context-compression-expand-panel"),
			).toBeTruthy();
			expect(
				getByText("You discussed Q3 revenue ($4.2M) and a segment breakdown."),
			).toBeTruthy();
			expect(getByRole("button", { name: "Hide what was kept" })).toBeTruthy();
		});

		it("animates the kept-excerpt panel out instead of removing it instantly on collapse", async () => {
			const messages = singleMessage();
			const { getByTestId, getByRole } = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				contextCompressionMarkers: [
					{
						id: "snap-collapse",
						trigger: "automatic",
						status: "valid",
						sourceEndMessageId: "message-1",
						createdAt: Date.now(),
						updatedAt: Date.now(),
						sourceMessageCount: 3,
						summaryExcerpt: "Discussed the roadmap and next steps.",
					},
				],
			});

			const marker = getByTestId("context-compression-marker-snap-collapse");
			const toggle = getByRole("button", { name: "Show what was kept" });
			await fireEvent.click(toggle);
			expect(
				marker.querySelector(".context-compression-expand-panel"),
			).toBeTruthy();

			await fireEvent.click(
				getByRole("button", { name: "Hide what was kept" }),
			);
			// An out: transition delays removal — the panel should still be in
			// the DOM right after collapsing (mid-animation), not gone instantly.
			expect(
				marker.querySelector(".context-compression-expand-panel"),
			).toBeTruthy();
		});

		it("renders the failed state with the consequence note and a Retry affordance", () => {
			const messages = singleMessage();
			const { getByTestId, getByText } = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				contextCompressionMarkers: [
					{
						id: "snap-failed",
						trigger: "automatic",
						status: "failed",
						sourceEndMessageId: "message-1",
						createdAt: Date.now(),
						updatedAt: Date.now(),
					},
				],
			});

			const marker = getByTestId("context-compression-marker-snap-failed");
			expect(marker).toHaveClass("context-compression-chip");
			expect(marker).toHaveClass("context-compression-chip--failed");
			expect(
				getByText(
					"Couldn't summarize older messages — the full conversation stays in view.",
				),
			).toBeTruthy();
			expect(getByText("Retry")).toBeTruthy();
		});

		it("renders the chip-divider hairline lines flanking the pill", () => {
			const messages = singleMessage();
			const { getByTestId } = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				contextCompressionMarkers: [
					{
						id: "snap-lines",
						trigger: "automatic",
						status: "valid",
						sourceEndMessageId: "message-1",
						createdAt: Date.now(),
						updatedAt: Date.now(),
						sourceMessageCount: 5,
					},
				],
			});

			const marker = getByTestId("context-compression-marker-snap-lines");
			const lines = marker.querySelectorAll(
				".context-compression-divider-line",
			);
			expect(lines.length).toBe(2);
		});
	});

	it("renders context compression markers as compact timeline events", () => {
		const messages: ChatMessage[] = [
			{
				id: "message-1",
				role: "assistant",
				content: "Earlier answer",
				timestamp: Date.now(),
			},
		];

		const { getByLabelText, getByTestId, getByText } = render(MessageArea, {
			messages,
			conversationId: "conv-1",
			contextCompressionMarkers: [
				{
					id: "snapshot-1",
					trigger: "manual",
					status: "valid",
					sourceEndMessageId: "message-1",
					createdAt: Date.now(),
					updatedAt: Date.now(),
					sourceMessageCount: 4,
					sourceTokenEstimate: 900,
					estimatedTokens: 150,
				},
			],
		});

		// The marker is an accessible note carrying the humanized summary copy.
		expect(getByTestId("context-compression-marker-snapshot-1")).toBe(
			getByLabelText("Summarized 4 earlier messages, saved 750 tokens."),
		);
		expect(
			getByText("Summarized 4 earlier messages, saved 750 tokens."),
		).toBeInTheDocument();
		expect(getByTestId("context-compression-marker-snapshot-1")).toHaveClass(
			"context-compression-chip--valid",
		);
	});

	it("scrolls to reveal file-production cards when they appear at the end of the chat", async () => {
		const initialMessage: ChatMessage = {
			id: "assistant-1",
			renderKey: "assistant-1",
			role: "assistant",
			content: "Here is the report.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
		};
		const job = makeFileProductionJob("assistant-1", { title: "Report" });

		const { container, getByText, rerender } = render(MessageArea, {
			messages: [initialMessage],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [],
		});

		const scrollContainer = container.querySelector(
			'[aria-live="polite"]',
		) as HTMLDivElement;
		expect(scrollContainer).toBeTruthy();

		let scrollHeight = 640;
		Object.defineProperty(scrollContainer, "clientHeight", {
			configurable: true,
			value: 640,
		});
		Object.defineProperty(scrollContainer, "scrollHeight", {
			configurable: true,
			get: () => scrollHeight,
		});

		scrollContainer.scrollTop = 0;
		await fireEvent.scroll(scrollContainer);

		scrollHeight = 960;
		await rerender({
			messages: [initialMessage],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [job],
		});

		await waitFor(() => {
			expect(getByText("report.pdf")).toBeInTheDocument();
			expect(scrollContainer.scrollTop).toBe(960);
		});
	});

	it("scrolls to reveal a picture card when it appears under the reply (plan 2b T2)", async () => {
		const reply: ChatMessage = {
			id: "assistant-pic",
			renderKey: "assistant-pic",
			role: "assistant",
			content: "Here is the lighthouse.",
			timestamp: Date.now(),
			isStreaming: false,
			isThinkingStreaming: false,
			thinkingSegments: [
				{
					type: "tool_call",
					callId: "call-pic",
					name: "make_image",
					input: { prompt: "a lighthouse", title: "Lighthouse" },
					status: "running",
				},
			],
		};
		const { container, rerender } = render(MessageArea, {
			messages: [reply],
			conversationId: "conv-pic",
			isThinkingActive: false,
			imageCards: [],
		});
		const scrollContainer = container.querySelector(
			'[aria-live="polite"]',
		) as HTMLDivElement;
		let scrollHeight = 640;
		Object.defineProperty(scrollContainer, "clientHeight", {
			configurable: true,
			value: 640,
		});
		Object.defineProperty(scrollContainer, "scrollHeight", {
			configurable: true,
			get: () => scrollHeight,
		});
		scrollContainer.scrollTop = 0;
		await fireEvent.scroll(scrollContainer);

		scrollHeight = 1100;
		await rerender({
			messages: [reply],
			conversationId: "conv-pic",
			isThinkingActive: false,
			imageCards: [
				pictureCard(
					[
						pictureTake({
							toolCallId: "call-pic",
							status: "queued",
							fileId: null,
						}),
					],
					{ pickedTakeId: null },
				),
			],
		});

		await waitFor(() => {
			expect(scrollContainer.scrollTop).toBe(1100);
		});
	});

	it("renders a running file-production row instead of a temporary generated-file row", async () => {
		const runningJob = makeFileProductionJob("assistant-1", {
			id: "job-running",
			title: "Draft report",
			status: "running",
			files: [],
		});

		const { container, queryByText } = render(MessageArea, {
			messages: [
				{
					id: "assistant-1",
					renderKey: "assistant-1",
					role: "assistant",
					content: "I am generating the file now.",
					timestamp: Date.now(),
					isStreaming: true,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [runningJob],
		});

		await waitFor(() => {
			expect(
				container.querySelector('[data-testid="file-production-card"]'),
			).toBeInTheDocument();
		});
		expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument();
		expect(queryByText("Draft report")).toBeInTheDocument();
		expect(
			queryByText("Generating files in the background."),
		).toBeInTheDocument();
		expect(queryByText("In-progress")).toBeNull();
		expect(queryByText("Generating...")).toBeNull();
	});

	it("attaches an unassigned active file-production job to the latest streaming assistant response", async () => {
		const runningJob = makeFileProductionJob(null, {
			id: "job-unassigned-running",
			title: "Immediate report",
			status: "running",
			files: [],
		});

		const { container } = render(MessageArea, {
			messages: [
				{
					id: "assistant-earlier",
					renderKey: "assistant-earlier",
					role: "assistant",
					content: "Earlier response",
					timestamp: Date.now(),
					isStreaming: false,
					isThinkingStreaming: false,
				},
				{
					id: "assistant-streaming",
					renderKey: "assistant-streaming",
					role: "assistant",
					content: "I am generating the file now.",
					timestamp: Date.now() + 1,
					isStreaming: true,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [runningJob],
		});

		const assistantMessages = container.querySelectorAll(
			'[data-testid="assistant-message"]',
		);
		await waitFor(() => {
			expect(
				container.querySelector('[data-testid="file-production-card"]'),
			).toBeInTheDocument();
		});
		const card = container.querySelector(
			'[data-testid="file-production-card"]',
		);

		expect(assistantMessages[0].contains(card)).toBe(false);
		expect(assistantMessages[1].contains(card)).toBe(true);
	});

	it("renders file-production cards above the evidence toggle inside the latest assistant response", () => {
		const messageTimestamp = Date.now();
		const evidenceItem = {
			id: "evidence-1",
			title: "Research note",
			sourceType: "document" as const,
			status: "selected" as const,
		};
		const job = makeFileProductionJob("assistant-inline-1", {
			id: "job-inline-1",
			title: "Summary",
			files: [
				{
					id: "file-inline-1",
					filename: "summary.txt",
					mimeType: "text/plain",
					sizeBytes: 128,
					downloadUrl: "/api/chat/files/file-inline-1/download",
					previewUrl: "/api/chat/files/file-inline-1/preview",
				},
			],
		});

		const { getByText, getByRole } = render(MessageArea, {
			messages: [
				{
					id: "assistant-inline-1",
					renderKey: "assistant-inline-1",
					role: "assistant",
					content: "Here is the finished file.",
					timestamp: messageTimestamp,
					isStreaming: false,
					isThinkingStreaming: false,
					evidenceSummary: {
						structuredWebSearch: false,
						groups: [
							{
								sourceType: "document",
								label: "Documents",
								reranked: false,
								items: [evidenceItem],
							},
						],
					},
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [job],
		});

		const producedFileName = getByText("summary.txt");
		const evidenceToggle = getByRole("button", { name: /Sources/i });
		expect(
			producedFileName.compareDocumentPosition(evidenceToggle) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("keeps file-production cards attached to the assistant response that created them", () => {
		const firstAssistantId = "assistant-created-file";
		const secondAssistantId = "assistant-follow-up";
		const job = makeFileProductionJob(firstAssistantId, {
			id: "job-scoped-1",
			title: "Scoped file",
			files: [
				{
					id: "file-scoped-1",
					filename: "scope.txt",
					mimeType: "text/plain",
					sizeBytes: 32,
					downloadUrl: "/api/chat/files/file-scoped-1/download",
					previewUrl: "/api/chat/files/file-scoped-1/preview",
				},
			],
		});

		const { container, getByText, rerender } = render(MessageArea, {
			messages: [
				{
					id: firstAssistantId,
					renderKey: firstAssistantId,
					role: "assistant",
					content: "First response",
					timestamp: Date.now(),
					isStreaming: false,
					isThinkingStreaming: false,
				},
				{
					id: secondAssistantId,
					renderKey: secondAssistantId,
					role: "assistant",
					content: "Second response",
					timestamp: Date.now() + 1,
					isStreaming: false,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [job],
		});

		const assistantMessages = container.querySelectorAll(
			'[data-testid="assistant-message"]',
		);
		expect(getByText("scope.txt")).toBeInTheDocument();
		expect(assistantMessages[0]).toHaveTextContent("scope.txt");
		expect(assistantMessages[1]).not.toHaveTextContent("scope.txt");

		void rerender({
			messages: [
				{
					id: firstAssistantId,
					renderKey: firstAssistantId,
					role: "assistant",
					content: "First response",
					timestamp: Date.now(),
					isStreaming: false,
					isThinkingStreaming: false,
				},
				{
					id: secondAssistantId,
					renderKey: secondAssistantId,
					role: "assistant",
					content: "Second response",
					timestamp: Date.now() + 1,
					isStreaming: false,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [job],
		});

		expect(getByText("scope.txt")).toBeInTheDocument();
		expect(assistantMessages[0]).toHaveTextContent("scope.txt");
		expect(assistantMessages[1]).not.toHaveTextContent("scope.txt");
	});

	it("renders a file job with multiple outputs in one card for the assistant response", async () => {
		const messageTimestamp = Date.now();
		const fileProductionJob: FileProductionJob = {
			id: "job-grouped-1",
			conversationId: "conv-1",
			assistantMessageId: "assistant-job-1",
			title: "Quarterly report package",
			status: "succeeded",
			stage: null,
			createdAt: messageTimestamp,
			updatedAt: messageTimestamp,
			warnings: [],
			dismissed: false,
			error: null,
			sourceMode: null,
			files: [
				{
					id: "file-pdf",
					filename: "quarterly-report.pdf",
					mimeType: "application/pdf",
					sizeBytes: 2048,
					downloadUrl: "/api/chat/files/file-pdf/download",
					previewUrl: "/api/chat/files/file-pdf/preview",
				},
				{
					id: "file-html",
					filename: "quarterly-report.html",
					mimeType: "text/html",
					sizeBytes: 4096,
					downloadUrl: "/api/chat/files/file-html/download",
					previewUrl: "/api/chat/files/file-html/preview",
				},
			],
		};

		const { container, getAllByText, getByText } = render(MessageArea, {
			messages: [
				{
					id: "assistant-job-1",
					renderKey: "assistant-job-1",
					role: "assistant",
					content: "I created the report package.",
					timestamp: messageTimestamp,
					isStreaming: false,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [fileProductionJob],
		});

		await waitFor(() => {
			expect(
				container.querySelectorAll('[data-testid="file-production-card"]'),
			).toHaveLength(1);
		});
		expect(getByText("2 files")).toBeInTheDocument();
		expect(getAllByText("quarterly-report.pdf")).toHaveLength(1);
		expect(getByText("quarterly-report.html")).toBeInTheDocument();
	});

	it("renders Atlas jobs inside the assistant response they belong to", async () => {
		const onAtlasLifecycleAction = vi.fn();
		const messageTimestamp = Date.now();
		const atlasJob = makeAtlasJob("assistant-atlas-1", {
			status: "succeeded",
			profile: "in-depth",
			completedAt: messageTimestamp + 90_000,
			outputs: {
				fileProductionJobId: "file-job-1",
				htmlChatGeneratedFileId: "html-file-1",
				pdfChatGeneratedFileId: "pdf-file-1",
				markdownChatGeneratedFileId: "md-file-1",
			},
		});

		const { container, getByRole, getByTestId } = render(MessageArea, {
			messages: [
				{
					id: "assistant-atlas-1",
					renderKey: "assistant-atlas-1",
					role: "assistant",
					content: "Atlas is ready.",
					timestamp: messageTimestamp,
					isStreaming: false,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			atlasJobs: [atlasJob],
			onAtlasLifecycleAction,
		});

		const assistantMessage = container.querySelector(
			'[data-testid="assistant-message"]',
		);
		const card = getByTestId("atlas-activity-row");
		expect(assistantMessage?.contains(card)).toBe(true);
		expect(card).toHaveTextContent("Atlas report");
		expect(card).toHaveTextContent("2 sources");

		await fireEvent.click(getByRole("button", { name: "Continue Atlas" }));
		const panel = getByRole("region", { name: "Continue Atlas" });
		await fireEvent.input(within(panel).getByRole("textbox"), {
			target: { value: "Add one more section" },
		});
		await fireEvent.click(
			within(panel).getByRole("button", { name: "Continue Atlas" }),
		);

		expect(onAtlasLifecycleAction).toHaveBeenCalledWith(
			expect.objectContaining({
				jobId: atlasJob.id,
				action: "continue",
				message: "Add one more section",
			}),
		);
	});

	it("does not render normal file-production cards for Atlas messages", () => {
		const messageTimestamp = Date.now();
		const fileProductionJob = makeFileProductionJob("assistant-atlas-files", {
			id: "file-job-atlas-output",
			title: "Atlas output files",
			files: [
				{
					id: "file-atlas-pdf",
					filename: "atlas-output.pdf",
					mimeType: "application/pdf",
					sizeBytes: 4096,
					downloadUrl: "/api/chat/files/file-atlas-pdf/download",
					previewUrl: "/api/chat/files/file-atlas-pdf/preview",
				},
			],
		});
		const atlasJob = makeAtlasJob("assistant-atlas-files", {
			status: "succeeded",
			outputs: {
				fileProductionJobId: fileProductionJob.id,
				htmlChatGeneratedFileId: "atlas-html",
				pdfChatGeneratedFileId: "atlas-pdf",
				markdownChatGeneratedFileId: "atlas-md",
			},
		});

		const { container, getByTestId, queryByText } = render(MessageArea, {
			messages: [
				{
					id: "assistant-atlas-files",
					renderKey: "assistant-atlas-files",
					role: "assistant",
					content: "Atlas is ready.",
					timestamp: messageTimestamp,
					isStreaming: false,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [fileProductionJob],
			atlasJobs: [atlasJob],
		});

		expect(getByTestId("atlas-activity-row")).toBeInTheDocument();
		expect(
			container.querySelector('[data-testid="file-production-card"]'),
		).not.toBeInTheDocument();
		expect(queryByText("atlas-output.pdf")).not.toBeInTheDocument();
	});

	it("emits retry and cancel actions from file-production cards", async () => {
		const onRetryFileProductionJob = vi.fn();
		const onCancelFileProductionJob = vi.fn();
		const messageTimestamp = Date.now();
		const failedJob: FileProductionJob = {
			id: "job-failed",
			conversationId: "conv-1",
			assistantMessageId: "assistant-job-actions",
			title: "Failed report",
			status: "failed",
			stage: null,
			createdAt: messageTimestamp,
			updatedAt: messageTimestamp,
			warnings: [],
			dismissed: false,
			error: {
				code: "renderer_timeout",
				message: "Renderer timed out.",
				retryable: true,
			},
			sourceMode: null,
			files: [],
		};
		const runningJob: FileProductionJob = {
			...failedJob,
			id: "job-running",
			title: "Running report",
			status: "running",
			error: null,
		};

		const { getByRole } = render(MessageArea, {
			messages: [
				{
					id: "assistant-job-actions",
					renderKey: "assistant-job-actions",
					role: "assistant",
					content: "Working on files.",
					timestamp: messageTimestamp,
					isStreaming: false,
					isThinkingStreaming: false,
				},
			],
			conversationId: "conv-1",
			isThinkingActive: false,
			fileProductionJobs: [failedJob, runningJob],
			onRetryFileProductionJob,
			onCancelFileProductionJob,
		});

		await waitFor(() => {
			expect(getByRole("button", { name: "Try again" })).toBeInTheDocument();
		});
		await fireEvent.click(getByRole("button", { name: "Try again" }));
		await fireEvent.click(
			getByRole("button", { name: "Stop file production" }),
		);

		expect(onRetryFileProductionJob).toHaveBeenCalledWith("job-failed");
		expect(onCancelFileProductionJob).toHaveBeenCalledWith("job-running");
	});

	describe("pending writes (Issue 7.5 — getPendingWritesForMessage matching)", () => {
		function makePendingWrite(
			assistantMessageId: string | null,
			overrides: Partial<PendingWrite> = {},
		): PendingWrite {
			return {
				id: overrides.id ?? `pw-${assistantMessageId}`,
				conversationId: overrides.conversationId ?? "conv-1",
				assistantMessageId,
				status: overrides.status ?? "pending",
				provider: overrides.provider ?? "nextcloud",
				createdAt: overrides.createdAt ?? Date.now(),
				preview: overrides.preview ?? {
					title: "Save note.txt to /AlfyAI",
					detail: "files.put — /AlfyAI/note.txt",
					reversible: true,
					destructive: false,
					withinAllowlist: true,
					warnings: [],
				},
			};
		}

		it("renders a write already stamped with this message's id, and never on a different message", () => {
			const write = makePendingWrite("assistant-1");
			const { getByRole, queryAllByRole } = render(MessageArea, {
				messages: [
					{
						id: "assistant-1",
						renderKey: "assistant-1",
						role: "assistant",
						content: "Saved.",
						timestamp: Date.now(),
						isStreaming: false,
						isThinkingStreaming: false,
					},
					{
						id: "assistant-2",
						renderKey: "assistant-2",
						role: "assistant",
						content: "Unrelated.",
						timestamp: Date.now() + 1000,
						isStreaming: false,
						isThinkingStreaming: false,
					},
				],
				conversationId: "conv-1",
				isThinkingActive: false,
				pendingWrites: [write],
			});

			expect(
				getByRole("article", {
					name: "Needs your OK: Save note.txt to /AlfyAI",
				}),
			).toBeInTheDocument();
			// Only one card total — never duplicated onto the second message.
			expect(queryAllByRole("article", { name: /Needs your OK/ })).toHaveLength(
				1,
			);
		});

		it("attaches an unstamped write (assistantMessageId null) to the currently streaming assistant message", () => {
			const write = makePendingWrite(null, { createdAt: Date.now() });
			const { getByRole } = render(MessageArea, {
				messages: [
					{
						id: "assistant-streaming",
						renderKey: "assistant-streaming",
						role: "assistant",
						content: "Working on it.",
						timestamp: Date.now(),
						isStreaming: true,
						isThinkingStreaming: false,
					},
				],
				conversationId: "conv-1",
				isThinkingActive: false,
				pendingWrites: [write],
			});

			expect(
				getByRole("article", {
					name: "Needs your OK: Save note.txt to /AlfyAI",
				}),
			).toBeInTheDocument();
		});

		it("does not attach an unstamped write from a different conversation to the streaming message", () => {
			const write = makePendingWrite(null, {
				conversationId: "conv-other",
				createdAt: Date.now(),
			});
			const { queryByRole } = render(MessageArea, {
				messages: [
					{
						id: "assistant-streaming",
						renderKey: "assistant-streaming",
						role: "assistant",
						content: "Working on it.",
						timestamp: Date.now(),
						isStreaming: true,
						isThinkingStreaming: false,
					},
				],
				conversationId: "conv-1",
				isThinkingActive: false,
				pendingWrites: [write],
			});

			expect(
				queryByRole("article", { name: /Pending write/ }),
			).not.toBeInTheDocument();
		});

		it("wires Confirm/Cancel through to onConfirmWrite/onCancelWrite with the write id", async () => {
			const onConfirmWrite = vi.fn();
			const onCancelWrite = vi.fn();
			const write = makePendingWrite("assistant-1");

			const { getByRole } = render(MessageArea, {
				messages: [
					{
						id: "assistant-1",
						renderKey: "assistant-1",
						role: "assistant",
						content: "Saved.",
						timestamp: Date.now(),
						isStreaming: false,
						isThinkingStreaming: false,
					},
				],
				conversationId: "conv-1",
				isThinkingActive: false,
				pendingWrites: [write],
				onConfirmWrite,
				onCancelWrite,
			});

			await fireEvent.click(
				getByRole("button", { name: "Confirm: Save note.txt to /AlfyAI" }),
			);
			await fireEvent.click(
				getByRole("button", { name: "Cancel: Save note.txt to /AlfyAI" }),
			);

			expect(onConfirmWrite).toHaveBeenCalledWith(write.id);
			expect(onCancelWrite).toHaveBeenCalledWith(write.id);
		});
	});

	// "Ask me first": a reply that paused to ask the person is stored as segments, the
	// consecutive assistant rows of one reply. MessageArea works out where each row sits
	// in its reply (reply-segments.ts) and hands the bubble its place, its question and
	// the page's state for that question.
	describe("a reply in segments (Ask me first)", () => {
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
		const EVENING: AskQuestion = {
			question: "Which evening?",
			options: [{ label: "Friday" }, { label: "Saturday", recommended: true }],
		};

		function row(
			id: string,
			role: "user" | "assistant",
			content: string,
			overrides: Partial<ChatMessage> = {},
		): ChatMessage {
			return {
				id,
				renderKey: id,
				role,
				content,
				timestamp: Date.now(),
				isStreaming: false,
				isThinkingStreaming: false,
				...overrides,
			};
		}

		function asked(overrides: Partial<AskQuestionDto> = {}): AskQuestionDto {
			return {
				id: "q-1",
				conversationId: "conv-1",
				assistantMessageId: "a-1",
				toolCallId: "call-ask-1",
				questions: [WAY],
				status: "answered",
				answer: {
					kind: "answered",
					answers: [{ picked: [0], ownWords: null }],
				},
				createdAt: Date.now(),
				...overrides,
			};
		}

		/** The second question: the reply's second segment asked again, and it waits. */
		function askedAgain(
			overrides: Partial<AskQuestionDto> = {},
		): AskQuestionDto {
			return asked({
				id: "q-2",
				assistantMessageId: "a-2",
				toolCallId: "call-ask-2",
				questions: [EVENING],
				status: "waiting",
				answer: null,
				...overrides,
			});
		}

		/** One reply in two segments, after the person's message. */
		function twoSegments(): ChatMessage[] {
			return [
				row("u-1", "user", "Plan dad's 60th"),
				row("a-1", "assistant", FIRST_WORDS, {
					followUps: ["Anything to do first?"],
				}),
				row("a-2", "assistant", SECOND_WORDS, {
					continuesMessageId: "a-1",
					followUps: ["What about the guests?"],
				}),
			];
		}

		const askCall = (callId: string) =>
			({
				type: "tool_call",
				callId,
				name: "ask_user",
				input: {},
				status: "done",
				outputSummary: "Waiting for the user's answer.",
				metadata: { paused: true },
			}) as const;

		/** The bubble of a row: the element that holds its body, its buttons and its chips. */
		function bubbleOf(container: HTMLElement, id: string): HTMLElement {
			const body = container.querySelector(`[data-message-id="${id}"]`);
			return body?.parentElement as HTMLElement;
		}

		/** The card's answers are off for a moment after it appears. */
		async function wake() {
			await vi.advanceTimersByTimeAsync(400);
		}

		beforeEach(() => {
			uiLanguage.set("en");
			sessionStorage.clear();
			// Only the card's wake-up timer: the area's own frames stay as the suite set them.
			vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		});

		afterEach(() => {
			vi.useRealTimers();
		});

		// Owner, 2026-11-05, after his first live test: the asking segment's Sources between its
		// folded line and the words that carry on "read as the reply ending".
		it("draws one Sources row for the whole reply, after its last segment, from every segment's evidence", async () => {
			const evidenceOf = (title: string) =>
				({
					structuredWebSearch: true,
					groups: [
						{
							sourceType: "web",
							label: "Web",
							reranked: false,
							items: [
								{
									id: `id-${title}`,
									title,
									url: `https://example.com/${title}`,
									sourceType: "web",
									status: "selected",
								},
							],
						},
					],
				}) as ChatMessage["evidenceSummary"];
			const messages = [
				row("u-1", "user", "Plan dad's 60th"),
				row("a-1", "assistant", FIRST_WORDS, {
					evidenceSummary: evidenceOf("Pub"),
				}),
				row("a-2", "assistant", SECOND_WORDS, {
					continuesMessageId: "a-1",
					evidenceSummary: evidenceOf("Hotel"),
				}),
			];
			const { container, getAllByRole } = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				questions: [asked()],
			});

			const first = bubbleOf(container, "a-1");
			const second = bubbleOf(container, "a-2");
			// The asking segment's folded line is the last thing it draws.
			expect(within(first).getByTestId("ask-folded")).toBeInTheDocument();
			expect(
				within(first).queryAllByRole("button", { name: /Sources/i }),
			).toHaveLength(0);
			// The reply's one panel is under the last segment.
			const buttons = getAllByRole("button", { name: /Sources/i });
			expect(buttons).toHaveLength(1);
			expect(second.contains(buttons[0])).toBe(true);
			// ... and holds what both segments found.
			await fireEvent.click(buttons[0]);
			expect(await within(second).findByText("Pub")).toBeInTheDocument();
			expect(within(second).getByText("Hotel")).toBeInTheDocument();
		});

		it("draws a reply's segments as one reply and hands each its question", () => {
			const { container, queryAllByRole } = render(MessageArea, {
				messages: twoSegments(),
				conversationId: "conv-1",
				questions: [asked(), askedAgain()],
			});

			const first = bubbleOf(container, "a-1");
			const second = bubbleOf(container, "a-2");
			expect(
				container.querySelectorAll('[data-testid="assistant-message"]'),
			).toHaveLength(2);

			// The first segment's question is answered: its folded line, no card.
			const line = within(first).getByTestId("ask-folded");
			expect(line).toHaveTextContent("Which way should we take it?");
			expect(line).toHaveTextContent("A party at home");
			expect(within(first).queryByTestId("ask-card")).toBeNull();
			// The second asked again and waits: the card, last in that segment.
			const card = within(second).getByTestId("ask-card");
			expect(card).toHaveTextContent("Which evening?");
			expect(card.parentElement?.lastElementChild).toBe(card);
			expect(within(second).queryByTestId("ask-folded")).toBeNull();
			expect(
				queryAllByRole("article", { name: "Alfy's question" }),
			).toHaveLength(1);

			// The second segment carries on from the first: no gap of its own above it.
			expect(first.classList.contains("pt-0")).toBe(false);
			expect(second.classList.contains("pt-0")).toBe(true);

			// The reply is not over while a question waits: no buttons, no chips.
			for (const bubble of [first, second]) {
				expect(
					within(bubble).queryByRole("button", { name: "Copy message" }),
				).toBeNull();
			}
			expect(
				container.querySelector('[data-testid="follow-up-chips"]'),
			).toBeNull();
		});

		it("gives the reply its buttons and its follow-up chips once, after the last segment, when no question waits", () => {
			const { container } = render(MessageArea, {
				messages: twoSegments(),
				conversationId: "conv-1",
				questions: [asked()],
			});

			const first = bubbleOf(container, "a-1");
			const second = bubbleOf(container, "a-2");
			expect(
				within(second).getByRole("button", { name: "Copy message" }),
			).toBeInTheDocument();
			expect(within(second).getByTestId("follow-up-chips")).toHaveTextContent(
				"What about the guests?",
			);
			expect(
				container.querySelectorAll('[data-testid="follow-up-chips"]'),
			).toHaveLength(1);
			expect(
				within(first).queryByRole("button", { name: "Copy message" }),
			).toBeNull();
			expect(within(first).queryByTestId("follow-up-chips")).toBeNull();
			// The first segment's question is the folded line in the first.
			expect(within(first).getByTestId("ask-folded")).toBeInTheDocument();
		});

		it("says what the person chose under the reply's last segment, from its first", async () => {
			const messages = twoSegments();
			// The choices are recorded on the first row; the resume's row has none of its own.
			messages[1] = {
				...messages[1],
				userIntent: {
					skill: { id: "skill-1", displayName: "Contract review" },
					webSearch: true,
				},
			};
			const { container, rerender } = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				questions: [asked()],
			});

			// One line for the reply, under its last segment: the first, continued, draws none.
			expect(
				container.querySelectorAll('[data-testid="message-provenance"]'),
			).toHaveLength(1);
			const line = within(bubbleOf(container, "a-2")).getByTestId(
				"message-provenance",
			);
			expect(
				within(line).getByTestId("message-provenance-skill"),
			).toHaveTextContent("Contract review");
			expect(
				within(line).getByTestId("message-provenance-web"),
			).toBeInTheDocument();
			expect(
				within(bubbleOf(container, "a-1")).queryByTestId("message-provenance"),
			).toBeNull();

			// Not while the reply is still going on: the last segment asked again.
			await rerender({ questions: [asked(), askedAgain()] });
			expect(
				container.querySelector('[data-testid="message-provenance"]'),
			).toBeNull();
		});

		it("copies the words of every segment from the reply's one Copy button", async () => {
			const writeText = vi.fn().mockResolvedValue(undefined);
			Object.defineProperty(navigator, "clipboard", {
				configurable: true,
				value: { writeText },
			});
			const { container } = render(MessageArea, {
				messages: twoSegments(),
				conversationId: "conv-1",
				questions: [asked()],
			});

			await fireEvent.click(
				within(bubbleOf(container, "a-2")).getByRole("button", {
					name: "Copy message",
				}),
			);

			expect(writeText).toHaveBeenCalledWith(
				`${FIRST_WORDS}\n\n${SECOND_WORDS}`,
			);
		});

		it("draws a chat with no questions as it always was", () => {
			const { container } = render(MessageArea, {
				messages: twoSegments().map((message) => ({
					...message,
					continuesMessageId: undefined,
				})),
				conversationId: "conv-1",
			});

			for (const id of ["a-1", "a-2"]) {
				expect(
					within(bubbleOf(container, id)).getByRole("button", {
						name: "Copy message",
					}),
				).toBeInTheDocument();
				expect(bubbleOf(container, id).classList.contains("pt-0")).toBe(false);
			}
			expect(container.querySelector('[data-testid="ask-card"]')).toBeNull();
			expect(container.querySelector('[data-testid="ask-folded"]')).toBeNull();
		});

		it("starts a reply of its own at a segment whose first row is not loaded", () => {
			const { container } = render(MessageArea, {
				messages: [
					row("u-2", "user", "And then?"),
					row("a-2", "assistant", SECOND_WORDS, {
						continuesMessageId: "a-1-not-loaded",
					}),
				],
				conversationId: "conv-1",
			});

			expect(bubbleOf(container, "a-2").classList.contains("pt-0")).toBe(false);
			expect(
				within(bubbleOf(container, "a-2")).getByRole("button", {
					name: "Copy message",
				}),
			).toBeInTheDocument();
		});

		// The segments of one reply are drawn close together: the continuation pulls up
		// over the thread's `gap-lg` (`-mt-lg`, the same token) and the segment above gives
		// up its bottom padding (`pb-0`), about 18 px from a folded line to the words that
		// carry on, as the mockup draws it. A negative margin would pull any row drawn
		// between the two up with it, so when the area draws one (an instruction offer, a
		// compression marker or the fork boundary under the upper row, the import boundary
		// above the lower) both rows keep their normal spacing.
		describe("the rows of one reply drawn close together", () => {
			const joinedAbove = (bubble: HTMLElement) =>
				bubble.classList.contains("-mt-lg");
			const joinedBelow = (bubble: HTMLElement) =>
				bubble.classList.contains("pb-0");

			it("pulls the continuation up over the thread's gap and takes the bottom padding off the segment above", () => {
				const { container } = render(MessageArea, {
					messages: [
						...twoSegments(),
						row("u-2", "user", "Thanks!"),
						row("a-3", "assistant", "You're welcome."),
					],
					conversationId: "conv-1",
					questions: [asked()],
				});

				const first = bubbleOf(container, "a-1");
				const second = bubbleOf(container, "a-2");
				// The continuation: no top padding of its own, and pulled up over the gap.
				expect(second).toHaveClass("pt-0");
				expect(joinedAbove(second)).toBe(true);
				expect(joinedBelow(second)).toBe(false);
				// The segment above gives up its bottom padding.
				expect(joinedBelow(first)).toBe(true);
				expect(joinedAbove(first)).toBe(false);
				expect(first).not.toHaveClass("pt-0");
				// The person's message and the reply after it are rows of their own.
				for (const id of ["u-1", "u-2", "a-3"]) {
					const bubble = bubbleOf(container, id);
					expect(joinedAbove(bubble)).toBe(false);
					expect(joinedBelow(bubble)).toBe(false);
					expect(bubble).not.toHaveClass("pt-0");
				}
			});

			it("joins the middle segment of a reply in three on both sides", () => {
				const { container } = render(MessageArea, {
					messages: [
						...twoSegments(),
						row("a-3", "assistant", "Last.", { continuesMessageId: "a-2" }),
					],
					conversationId: "conv-1",
					questions: [
						asked(),
						askedAgain({
							status: "answered",
							answer: { kind: "left_to_alfy" },
						}),
					],
				});

				const [first, middle, last] = ["a-1", "a-2", "a-3"].map((id) =>
					bubbleOf(container, id),
				);
				expect([joinedAbove(first), joinedBelow(first)]).toEqual([false, true]);
				expect([joinedAbove(middle), joinedBelow(middle)]).toEqual([
					true,
					true,
				]);
				expect([joinedAbove(last), joinedBelow(last)]).toEqual([true, false]);
			});

			it("joins nothing while the first segment's question waits and no segment carries on yet", () => {
				const { container } = render(MessageArea, {
					messages: [
						row("u-1", "user", "Plan dad's 60th"),
						row("a-1", "assistant", FIRST_WORDS),
					],
					conversationId: "conv-1",
					questions: [asked({ status: "waiting", answer: null })],
				});

				// The row is continued below, but there is no row below to be close to.
				expect(joinedBelow(bubbleOf(container, "a-1"))).toBe(false);
				expect(joinedAbove(bubbleOf(container, "a-1"))).toBe(false);
			});

			const sitsBetween = (
				container: HTMLElement,
				testId: string,
				upper: string,
				lower: string,
			) => {
				const mark = container.querySelector(`[data-testid="${testId}"]`);
				const above = bubbleOf(container, upper);
				const below = bubbleOf(container, lower);
				return (
					mark !== null &&
					Boolean(
						above.compareDocumentPosition(mark) &
							Node.DOCUMENT_POSITION_FOLLOWING,
					) &&
					Boolean(
						mark.compareDocumentPosition(below) &
							Node.DOCUMENT_POSITION_FOLLOWING,
					)
				);
			};

			const offer = {
				id: "offer-1",
				status: "pending" as const,
				text: "Only suggest trains, no flights.",
				scope: { kind: "personal" as const },
				createdAt: 1_770_000_000_000,
			};

			const COMPRESSION_MARKER = {
				id: "snap-1",
				trigger: "automatic" as const,
				status: "valid" as const,
				sourceEndMessageId: "a-1",
				createdAt: 1,
				updatedAt: 1,
			};

			const FORK_ORIGIN = {
				forkConversationId: "conv-1",
				sourceConversationId: "source-conv",
				sourceAssistantMessageId: "source-assistant-1",
				sourceConversationIdAvailable: true,
				sourceAssistantMessageIdAvailable: true,
				copiedForkPointMessageId: "a-1",
				sourceTitle: "Source title",
				forkSequence: 1,
				createdAt: 1,
			};

			it.each([
				{
					what: "an instruction offer under the segment above",
					testId: "instruction-suggestion",
					messages: () => {
						const [user, first, second] = twoSegments();
						return [
							user,
							{ ...first, instructionSuggestions: [offer] },
							second,
						];
					},
					props: {},
				},
				{
					what: "a compression marker under the segment above",
					testId: `context-compression-marker-${COMPRESSION_MARKER.id}`,
					messages: twoSegments,
					props: { contextCompressionMarkers: [COMPRESSION_MARKER] },
				},
				{
					what: "the fork boundary under the segment above",
					testId: "fork-boundary-marker",
					messages: twoSegments,
					props: { forkOrigin: FORK_ORIGIN },
				},
				{
					what: "the import boundary above the continuation",
					testId: "import-boundary-marker",
					messages: () => {
						const [user, first, second] = twoSegments();
						return [
							{ ...user, importSource: "chatgpt" },
							{ ...first, importSource: "chatgpt" },
							second,
						];
					},
					props: {},
				},
			])(
				"keeps the normal spacing of both rows when $what sits between them",
				({ testId, messages, props }) => {
					const { container } = render(MessageArea, {
						messages: messages() as ChatMessage[],
						conversationId: "conv-1",
						questions: [asked()],
						...props,
					});

					// The mark is really between the two bubbles...
					expect(sitsBetween(container, testId, "a-1", "a-2")).toBe(true);
					// ...so neither row is drawn up against the other. The continuation still
					// has no top padding of its own, which is the reply's rule, not the pair's.
					const first = bubbleOf(container, "a-1");
					const second = bubbleOf(container, "a-2");
					expect(joinedBelow(first)).toBe(false);
					expect(joinedAbove(second)).toBe(false);
					expect(second).toHaveClass("pt-0");
				},
			);

			it("still joins the rows when what the area draws is under the last segment, or is not drawn", () => {
				const [user, first, second] = twoSegments();
				const { container } = render(MessageArea, {
					messages: [
						user,
						// An offer already answered draws nothing; a pending one under the last
						// segment is below the pair, not between its rows.
						{
							...first,
							instructionSuggestions: [
								{ ...offer, id: "o-1", status: "dismissed" },
							],
						},
						{ ...second, instructionSuggestions: [offer] },
					],
					conversationId: "conv-1",
					questions: [asked()],
					contextCompressionMarkers: [
						{ ...COMPRESSION_MARKER, sourceEndMessageId: "a-2" },
					],
				});

				expect(
					container.querySelectorAll('[data-testid="instruction-suggestion"]'),
				).toHaveLength(1);
				expect(joinedBelow(bubbleOf(container, "a-1"))).toBe(true);
				expect(joinedAbove(bubbleOf(container, "a-2"))).toBe(true);
			});

			it("draws no instruction offer in an incognito chat, so it keeps the rows joined", () => {
				const [user, first, second] = twoSegments();
				const { container } = render(MessageArea, {
					messages: [
						user,
						{ ...first, instructionSuggestions: [offer] },
						second,
					],
					conversationId: "conv-1",
					questions: [asked()],
					isIncognito: true,
				});

				expect(
					container.querySelector('[data-testid="instruction-suggestion"]'),
				).toBeNull();
				expect(joinedBelow(bubbleOf(container, "a-1"))).toBe(true);
				expect(joinedAbove(bubbleOf(container, "a-2"))).toBe(true);
			});
		});

		it("puts a question that is not stamped yet on the streaming segment, and only one of this chat", () => {
			const messages = [
				row("u-1", "user", "Plan dad's 60th"),
				row("a-1", "assistant", FIRST_WORDS, {
					isStreaming: true,
					thinkingSegments: [askCall("call-ask-1")],
				}),
			];
			const unstamped = asked({
				assistantMessageId: null,
				status: "waiting",
				answer: null,
			});

			const mine = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				questions: [unstamped],
			});
			expect(
				within(bubbleOf(mine.container, "a-1")).getByTestId("ask-card"),
			).toBeInTheDocument();
			mine.unmount();

			// The same question read for another chat is not this chat's to draw.
			const other = render(MessageArea, {
				messages,
				conversationId: "conv-1",
				questions: [{ ...unstamped, conversationId: "conv-other" }],
			});
			expect(
				other.container.querySelector('[data-testid="ask-card"]'),
			).toBeNull();
		});

		it("draws neither card nor line for an ask call whose question row is missing, as in a fork, and leaves the call out of the rail", () => {
			const { container } = render(MessageArea, {
				messages: [
					row("u-1", "user", "Plan dad's 60th"),
					row("a-1", "assistant", FIRST_WORDS, {
						thinkingSegments: [askCall("call-ask-1")],
					}),
				],
				conversationId: "conv-1",
				questions: [],
			});

			expect(container.querySelector('[data-testid="ask-card"]')).toBeNull();
			expect(container.querySelector('[data-testid="ask-folded"]')).toBeNull();
			expect(container.querySelector(".thinking-block")).toBeNull();
			// Nothing waits and nothing carries on: the reply ends there with its buttons.
			expect(
				within(bubbleOf(container, "a-1")).getByRole("button", {
					name: "Copy message",
				}),
			).toBeInTheDocument();
		});

		it("hands the card its page state by question id, and an answer back to the page", async () => {
			const onAnswerQuestion = vi.fn();
			const { container, rerender } = render(MessageArea, {
				messages: twoSegments(),
				conversationId: "conv-1",
				questions: [asked(), askedAgain()],
				askActionState: {},
				onAnswerQuestion,
			});
			await wake();
			const options = () =>
				within(bubbleOf(container, "a-2")).getAllByTestId("ask-option");

			expect(
				options().every((option) => !(option as HTMLButtonElement).disabled),
			).toBe(true);

			// Another question's state does not reach this card.
			await rerender({ askActionState: { "q-1": { busy: true } } });
			expect(
				options().every((option) => !(option as HTMLButtonElement).disabled),
			).toBe(true);

			await rerender({ askActionState: { "q-2": { busy: true } } });
			expect(
				options().every((option) => (option as HTMLButtonElement).disabled),
			).toBe(true);

			await rerender({ askActionState: { "q-2": { failed: true } } });
			expect(
				within(bubbleOf(container, "a-2")).getByTestId("ask-error"),
			).toBeInTheDocument();

			await fireEvent.click(options()[1]);
			expect(onAnswerQuestion).toHaveBeenCalledWith("q-2", {
				kind: "answered",
				answers: [{ picked: [1], ownWords: null }],
			});
		});

		it("keeps the card live while the messages are read-only, as they are while a question waits", async () => {
			const onAnswerQuestion = vi.fn();
			// An earlier, finished reply of the same chat: it is where a button that
			// read-only takes away would show (the waiting reply has no buttons at all).
			const { container, getByRole, rerender } = render(MessageArea, {
				messages: [
					row("u-0", "user", "Hello"),
					row("a-0", "assistant", "Hello! How can I help?"),
					...twoSegments(),
				],
				conversationId: "conv-1",
				questions: [asked(), askedAgain()],
				readOnly: true,
				onAnswerQuestion,
				onRegenerate: vi.fn(),
			});
			await wake();
			const earlierReply = () => within(bubbleOf(container, "a-0"));

			// Nothing on the messages changes what was said...
			expect(
				earlierReply().queryByRole("button", { name: "Regenerate response" }),
			).toBeNull();
			// ...and the card still takes the answer.
			await fireEvent.click(getByRole("button", { name: "Decide for me" }));

			expect(onAnswerQuestion).toHaveBeenCalledWith("q-2", {
				kind: "left_to_alfy",
			});

			// The control: were the messages not read-only, that button would be there.
			await rerender({ readOnly: false });
			expect(
				earlierReply().getByRole("button", { name: "Regenerate response" }),
			).toBeInTheDocument();
		});

		it("takes one answer when the page raises busy inside onAnswerQuestion", async () => {
			const onAnswer = vi.fn();
			const { container } = render(MessageAreaAskHarness, {
				messages: twoSegments(),
				questions: [asked(), askedAgain()],
				onAnswer,
			});
			await wake();
			const [friday, saturday] = within(
				bubbleOf(container, "a-2"),
			).getAllByTestId("ask-option");

			// Two presses in the same task: the second finds the card already off.
			friday.click();
			saturday.click();
			await tick();

			expect(onAnswer).toHaveBeenCalledTimes(1);
			expect(onAnswer).toHaveBeenCalledWith("q-2", {
				kind: "answered",
				answers: [{ picked: [0], ownWords: null }],
			});
			expect(
				within(bubbleOf(container, "a-2"))
					.getAllByTestId("ask-option")
					.every((option) => (option as HTMLButtonElement).disabled),
			).toBe(true);
		});

		// The end of the thread is its bottom, unless the last row draws a question that
		// waits and the card does not fit: then it is the card's top, so the reader meets
		// the question and the X and not the rows under the card. Every way the view goes
		// to the end asks the one resolver (`endScrollTop`); the button that jumps to the
		// latest message is the way a test can ask for it here. The hold, which is what
		// opens a chat on a card, needs a ResizeObserver that jsdom does not have: the
		// browser run holds it (tests/e2e/ask-me-first.spec.ts, at 360 and 390 px). jsdom
		// lays nothing out, so the geometry is stood in: a thread 1400 px tall seen
		// through a 500 px view (900 px of scroll at most), whose view starts 100 px down
		// the page.
		describe("the end of the thread while a question waits", () => {
			const THREAD = { clientHeight: 500, scrollHeight: 1400, viewTop: 100 };

			function rectAt(top: number): DOMRect {
				return {
					top,
					bottom: top,
					left: 0,
					right: 0,
					width: 0,
					height: 0,
					x: 0,
					y: top,
					toJSON: () => ({}),
				};
			}

			/** The reader has scrolled up from the end, and the jump button is there. */
			async function threadWithCardAt(
				cardTop: number,
				question: Partial<AskQuestionDto>,
				// How far below where it rests the card is drawn: its entrance moves it
				// with a transform, and the page reports the drawn rect.
				drawnLift = 0,
			) {
				const view = render(MessageArea, {
					messages: [
						row("u-1", "user", "Plan dad's 60th"),
						row("a-1", "assistant", FIRST_WORDS),
					],
					conversationId: "conv-1",
					questions: [asked(question)],
				});
				const scrollContainer = view.container.querySelector(
					".scroll-container",
				) as HTMLDivElement;
				Object.defineProperty(scrollContainer, "clientHeight", {
					configurable: true,
					value: THREAD.clientHeight,
				});
				Object.defineProperty(scrollContainer, "scrollHeight", {
					configurable: true,
					value: THREAD.scrollHeight,
				});
				scrollContainer.getBoundingClientRect = () => rectAt(THREAD.viewTop);
				// The card sits `cardTop` px down the thread, wherever the view is.
				const card = within(bubbleOf(view.container, "a-1")).queryByTestId(
					"ask-card",
				);
				// A question that waits is a card; one that does not is its folded line.
				expect(card !== null).toBe(question.status === "waiting");
				if (card) {
					card.getBoundingClientRect = () =>
						rectAt(
							THREAD.viewTop + cardTop - scrollContainer.scrollTop + drawnLift,
						);
					if (drawnLift !== 0) {
						card.style.transform = `matrix(1, 0, 0, 1, 0, ${drawnLift})`;
					}
				}
				scrollContainer.scrollTop = 900;
				await fireEvent.scroll(scrollContainer);
				scrollContainer.scrollTop = 0;
				await fireEvent.scroll(scrollContainer);
				const button = await waitFor(() =>
					view.getByTestId("jump-to-latest-button"),
				);
				return { scrollContainer, button };
			}

			const waiting = { status: "waiting", answer: null } as const;

			it("is the top of the card, just under the top edge, when the card does not fit", async () => {
				// At the bottom the card's top would be 100 px above the view.
				const { scrollContainer, button } = await threadWithCardAt(
					800,
					waiting,
				);

				await fireEvent.click(button);

				expect(scrollContainer.scrollTop).toBe(800 - THREAD_END_CARD_INSET_PX);
			});

			it("is where the card rests while it is still moving in, not where its entrance has drawn it", async () => {
				// The entrance (a transform) draws the card 10 px low for a moment. Nothing
				// aims again once it has landed, since its size never changes, so an aim
				// taken at its first frame would leave it 10 px too high for good.
				const { scrollContainer, button } = await threadWithCardAt(
					800,
					waiting,
					10,
				);

				await fireEvent.click(button);

				expect(scrollContainer.scrollTop).toBe(800 - THREAD_END_CARD_INSET_PX);
			});

			it("is the bottom, as it was, when the card fits", async () => {
				// At the bottom the card's top is 50 px into the view.
				const { scrollContainer, button } = await threadWithCardAt(
					950,
					waiting,
				);

				await fireEvent.click(button);

				expect(scrollContainer.scrollTop).toBe(THREAD.scrollHeight);
			});

			it("is the bottom once the question is answered and the card has folded into its line", async () => {
				const { scrollContainer, button } = await threadWithCardAt(800, {});

				await fireEvent.click(button);

				expect(scrollContainer.scrollTop).toBe(THREAD.scrollHeight);
			});

			// A hold keeps the end of the thread in view while the thread settles; it ends
			// when the reader takes over. On a card's top the reader's wheel is such a move
			// (a scroll down inside a tall card used to leave the hold set, and the next
			// resize pulled the view back to the card's top), but on the real bottom it is
			// not: a thread still settling, or a trackpad's momentum after a jump, would lose
			// its hold. Holding needs a ResizeObserver, which jsdom does not have: this one
			// is stood in, and the test makes the thread resize by calling it.
			describe("the reader's wheel on a held end", () => {
				const resizeCallbacks: Array<() => void> = [];

				beforeEach(() => {
					resizeCallbacks.length = 0;
					vi.stubGlobal(
						"ResizeObserver",
						class {
							constructor(callback: ResizeObserverCallback) {
								resizeCallbacks.push(() =>
									callback([], this as unknown as ResizeObserver),
								);
							}
							observe() {}
							unobserve() {}
							disconnect() {}
						},
					);
				});

				afterEach(() => {
					vi.unstubAllGlobals();
				});

				const threadResizes = () => {
					for (const callback of resizeCallbacks) callback();
				};

				it("holds the top of a card while the reader does not take over", async () => {
					const { scrollContainer, button } = await threadWithCardAt(
						800,
						waiting,
					);
					await fireEvent.click(button);
					expect(scrollContainer.scrollTop).toBe(
						800 - THREAD_END_CARD_INSET_PX,
					);

					// The thread settles and the view has moved: the hold puts it back.
					scrollContainer.scrollTop = 850;
					threadResizes();

					expect(scrollContainer.scrollTop).toBe(
						800 - THREAD_END_CARD_INSET_PX,
					);
				});

				it("hands the view to the reader when the wheel turns on a held card top", async () => {
					const { scrollContainer, button } = await threadWithCardAt(
						800,
						waiting,
					);
					await fireEvent.click(button);

					// The reader scrolls down inside the tall card.
					scrollContainer.scrollTop = 850;
					await fireEvent.wheel(scrollContainer, { deltaY: 120 });
					threadResizes();

					expect(scrollContainer.scrollTop).toBe(850);
				});

				it("keeps a hold on the real bottom through the wheel", async () => {
					// The card fits: the end of the thread is its bottom.
					const { scrollContainer, button } = await threadWithCardAt(
						950,
						waiting,
					);
					await fireEvent.click(button);
					expect(scrollContainer.scrollTop).toBe(THREAD.scrollHeight);

					scrollContainer.scrollTop = 1390;
					await fireEvent.wheel(scrollContainer, { deltaY: 120 });
					threadResizes();

					expect(scrollContainer.scrollTop).toBe(THREAD.scrollHeight);
				});
			});
		});
	});

	// B2 — floating "jump to latest" control, shown only once the user has
	// scrolled away from the live edge AND there is actually content below the
	// viewport to jump back to.
	describe("Chat Scroller presentation", () => {
		function turns(count: number): ChatMessage[] {
			const messages: ChatMessage[] = [];
			for (let i = 1; i <= count; i += 1) {
				messages.push({
					id: `user-${i}`,
					role: "user",
					content: `Question ${i}`,
					timestamp: Date.now(),
				});
				messages.push({
					id: `assistant-${i}`,
					role: "assistant",
					content: `Answer ${i}`,
					timestamp: Date.now(),
					isStreaming: false,
					isThinkingStreaming: false,
				});
			}
			return messages;
		}

		/** The reader at the live edge, then scrolled up with content below. */
		async function scrollAway(container: HTMLElement) {
			const scrollContainer = container.querySelector(
				".scroll-container",
			) as HTMLDivElement;
			Object.defineProperty(scrollContainer, "clientHeight", {
				configurable: true,
				value: 400,
			});
			Object.defineProperty(scrollContainer, "scrollHeight", {
				configurable: true,
				value: 1200,
			});
			scrollContainer.scrollTop = 800;
			await fireEvent.scroll(scrollContainer);
			scrollContainer.scrollTop = 0;
			await fireEvent.scroll(scrollContainer);
		}

		it("draws neither the ruler nor the capsule until the message area has a width", async () => {
			const { container, queryByTestId } = render(MessageArea, {
				messages: turns(8),
				conversationId: "conv-scroller-unmeasured",
			});
			await scrollAway(container);

			expect(queryByTestId("conversation-jump-rail")).not.toBeInTheDocument();
			expect(queryByTestId("jump-rail-capsule")).not.toBeInTheDocument();
		});

		it("draws the ruler on a wide chat, beside the round jump-to-latest button", async () => {
			surfaceWidth = 1200;
			const { container, getByTestId, queryByTestId } = render(MessageArea, {
				messages: turns(8),
				conversationId: "conv-scroller-wide",
			});
			await scrollAway(container);

			expect(getByTestId("conversation-jump-rail")).toBeInTheDocument();
			expect(queryByTestId("jump-rail-capsule")).not.toBeInTheDocument();
			await waitFor(() => getByTestId("jump-to-latest-button"));
		});

		it("draws no ruler, and a capsule in place of the round button, on a narrow chat once the reader has left the bottom", async () => {
			surfaceWidth = 390;
			const { container, getByTestId, queryByTestId } = render(MessageArea, {
				messages: turns(8),
				conversationId: "conv-scroller-narrow",
			});
			await scrollAway(container);

			const capsule = await waitFor(() => getByTestId("jump-rail-capsule"));
			expect(capsule).toHaveTextContent("/ 8");
			expect(queryByTestId("conversation-jump-rail")).not.toBeInTheDocument();
			expect(queryByTestId("jump-to-latest-button")).not.toBeInTheDocument();
		});

		it("draws no capsule on a narrow chat while the reader is at the bottom", () => {
			surfaceWidth = 390;
			const { queryByTestId } = render(MessageArea, {
				messages: turns(8),
				conversationId: "conv-scroller-narrow-bottom",
			});

			expect(queryByTestId("jump-rail-capsule")).not.toBeInTheDocument();
			expect(queryByTestId("conversation-jump-rail")).not.toBeInTheDocument();
		});

		it("keeps the round jump-to-latest button on a narrow chat too short for a scroller", async () => {
			surfaceWidth = 390;
			const { container, getByTestId, queryByTestId } = render(MessageArea, {
				messages: turns(3),
				conversationId: "conv-scroller-narrow-short",
			});
			await scrollAway(container);

			await waitFor(() => getByTestId("jump-to-latest-button"));
			expect(queryByTestId("jump-rail-capsule")).not.toBeInTheDocument();
		});
	});

	describe('"jump to latest" control (B2)', () => {
		function twoTurnMessages(): ChatMessage[] {
			return [
				{
					id: "user-1",
					role: "user",
					content: "Question",
					timestamp: Date.now(),
				},
				{
					id: "assistant-1",
					role: "assistant",
					content: "Answer",
					timestamp: Date.now(),
					isStreaming: false,
					isThinkingStreaming: false,
				},
			];
		}

		function mockScrollMetrics(
			scrollContainer: HTMLDivElement,
			{
				clientHeight,
				scrollHeight,
			}: { clientHeight: number; scrollHeight: number },
		) {
			Object.defineProperty(scrollContainer, "clientHeight", {
				configurable: true,
				value: clientHeight,
			});
			Object.defineProperty(scrollContainer, "scrollHeight", {
				configurable: true,
				value: scrollHeight,
			});
		}

		it('shows the "jump to latest" button once scrolled away with content below, and clicking it jumps back to the live edge', async () => {
			const { container, getByTestId, rerender } = render(MessageArea, {
				messages: twoTurnMessages(),
				conversationId: "conv-jump-to-latest",
				isThinkingActive: false,
			});

			const scrollContainer = container.querySelector(
				".scroll-container",
			) as HTMLDivElement;
			let scrollHeight = 1200;
			Object.defineProperty(scrollContainer, "clientHeight", {
				configurable: true,
				value: 400,
			});
			Object.defineProperty(scrollContainer, "scrollHeight", {
				configurable: true,
				get: () => scrollHeight,
			});

			// The reader is at the live edge, then scrolls up to the top. A
			// browser only fires a scroll event when the view moves; one that
			// finds the view where the thread last put it is the thread's own.
			scrollContainer.scrollTop = 800;
			await fireEvent.scroll(scrollContainer);
			scrollContainer.scrollTop = 0;
			await fireEvent.scroll(scrollContainer);

			const button = await waitFor(() => getByTestId("jump-to-latest-button"));
			expect(button).toBeInTheDocument();

			await fireEvent.click(button);

			// Click re-aligns to the live edge (instantScrollToBottom) ...
			expect(scrollContainer.scrollTop).toBe(1200);

			// ... and re-enables follow: simulate more content arriving below
			// (scrollHeight grows) while thinking is active — the auto-follow
			// branch only fires when shouldAutoScroll is true, so scrollTop
			// tracking the new bottom proves the click re-enabled it. Deliberately
			// not asserting the button's own DOM removal here: it plays a fade
			// outro (transition:fadeAware), and jsdom + this file's synchronous
			// requestAnimationFrame mock never let that outro settle, so waiting
			// on it would hang instead of asserting anything meaningful.
			scrollHeight = 1600;
			await rerender({
				messages: twoTurnMessages(),
				conversationId: "conv-jump-to-latest",
				isThinkingActive: true,
			});

			await waitFor(() => {
				expect(scrollContainer.scrollTop).toBe(1600);
			});
		});

		it('hides the "jump to latest" button at the live edge', async () => {
			const { container, queryByTestId } = render(MessageArea, {
				messages: twoTurnMessages(),
				conversationId: "conv-jump-to-latest-edge",
			});

			const scrollContainer = container.querySelector(
				".scroll-container",
			) as HTMLDivElement;
			mockScrollMetrics(scrollContainer, {
				clientHeight: 400,
				scrollHeight: 1200,
			});

			// Within 50px of the bottom — the live edge.
			scrollContainer.scrollTop = 1160;
			await fireEvent.scroll(scrollContainer);

			expect(queryByTestId("jump-to-latest-button")).not.toBeInTheDocument();
		});

		it("keeps following a streamed reply when its own scroll lands after the reply grew below", async () => {
			const streamingReply = (content: string): ChatMessage[] => [
				twoTurnMessages()[0],
				{
					id: "assistant-1",
					role: "assistant",
					content,
					timestamp: Date.now(),
					isStreaming: true,
					isThinkingStreaming: true,
				},
			];
			const { container, queryByTestId, rerender } = render(MessageArea, {
				messages: streamingReply("One"),
				conversationId: "conv-follow-batch",
				isThinkingActive: true,
			});
			const scrollContainer = container.querySelector(
				".scroll-container",
			) as HTMLDivElement;
			let scrollHeight = 1200;
			Object.defineProperty(scrollContainer, "clientHeight", {
				configurable: true,
				value: 400,
			});
			Object.defineProperty(scrollContainer, "scrollHeight", {
				configurable: true,
				get: () => scrollHeight,
			});

			// The thread follows the reply to the bottom ...
			await rerender({
				messages: streamingReply("One two"),
				conversationId: "conv-follow-batch",
				isThinkingActive: true,
			});
			await waitFor(() => expect(scrollContainer.scrollTop).toBe(1200));

			// ... and a rendered batch taller than the live edge lands below
			// before that write's scroll event arrives. That event is the
			// thread's own, not the reader leaving.
			scrollHeight = 1700;
			await fireEvent.scroll(scrollContainer);
			expect(queryByTestId("jump-to-latest-button")).not.toBeInTheDocument();

			await rerender({
				messages: streamingReply("One two three"),
				conversationId: "conv-follow-batch",
				isThinkingActive: true,
			});
			// A batch that tall glides (B-I1) to the bottom a browser can reach.
			await waitFor(() =>
				expect(scrollContainer.scrollTop).toBeGreaterThanOrEqual(1700 - 400),
			);
		});

		describe("a tall follow glides instead of cutting (final review B-I1)", () => {
			function streamingReply(content: string): ChatMessage[] {
				return [
					twoTurnMessages()[0],
					{
						id: "assistant-1",
						role: "assistant",
						content,
						timestamp: Date.now(),
						isStreaming: true,
						isThinkingStreaming: true,
					},
				];
			}

			async function followedThread() {
				// Real frames, one every 16 ms, so a glide has frames to move over.
				let framesPending = 0;
				vi.mocked(window.requestAnimationFrame).mockImplementation(
					(callback: FrameRequestCallback) => {
						framesPending += 1;
						return window.setTimeout(() => {
							framesPending -= 1;
							callback(performance.now());
						}, 16);
					},
				);
				const view = render(MessageArea, {
					messages: streamingReply("One"),
					conversationId: "conv-glide",
					isThinkingActive: true,
				});
				// Opening a chat jumps to the bottom on frames of its own. On a busy
				// machine they fell after the sizes below were set, in the middle of
				// the glide being measured, so they have to be over first.
				await tick();
				await waitFor(() => expect(framesPending).toBe(0));
				const scrollContainer = view.container.querySelector(
					".scroll-container",
				) as HTMLDivElement;
				const size = { scrollHeight: 1200 };
				Object.defineProperty(scrollContainer, "clientHeight", {
					configurable: true,
					value: 400,
				});
				Object.defineProperty(scrollContainer, "scrollHeight", {
					configurable: true,
					get: () => size.scrollHeight,
				});
				// jsdom does not clamp scrollTop; a browser stops at the bottom.
				let top = 0;
				const writes: number[] = [];
				Object.defineProperty(scrollContainer, "scrollTop", {
					configurable: true,
					get: () => top,
					set: (value: number) => {
						top = Math.min(value, size.scrollHeight - 400);
						writes.push(top);
					},
				});
				await view.rerender({
					messages: streamingReply("One two"),
					conversationId: "conv-glide",
					isThinkingActive: true,
				});
				await waitFor(() => expect(top).toBe(800));
				return { view, size, writes, top: () => top };
			}

			it("moves over several frames to a card that grew the thread 400 px", async () => {
				const { view, size, writes, top } = await followedThread();
				writes.length = 0;
				size.scrollHeight = 1600;
				await view.rerender({
					messages: streamingReply("One two three"),
					conversationId: "conv-glide",
					isThinkingActive: true,
				});
				await waitFor(() => expect(top()).toBe(1200));
				const between = writes.filter((value) => value > 801 && value < 1199);
				expect(between.length).toBeGreaterThanOrEqual(2);
				const steps = writes.map((value, index) =>
					index === 0 ? value - 800 : value - writes[index - 1],
				);
				expect(Math.max(...steps)).toBeLessThan(400);
			});

			it("cuts straight to it under reduced motion", async () => {
				const matchMedia = window.matchMedia;
				window.matchMedia = ((query: string) => ({
					matches: query.includes("prefers-reduced-motion"),
					media: query,
					onchange: null,
					addListener: () => {},
					removeListener: () => {},
					addEventListener: () => {},
					removeEventListener: () => {},
					dispatchEvent: () => false,
				})) as typeof window.matchMedia;
				try {
					const { view, size, writes } = await followedThread();
					writes.length = 0;
					size.scrollHeight = 1600;
					await view.rerender({
						messages: streamingReply("One two three"),
						conversationId: "conv-glide",
						isThinkingActive: true,
					});
					await waitFor(() => expect(writes).toContain(1200));
					expect(writes.filter((value) => value > 801 && value < 1199)).toEqual(
						[],
					);
				} finally {
					window.matchMedia = matchMedia;
				}
			});
		});

		it('shows the "jump to latest" button when the reader scrolls down short of content that grew below them', async () => {
			const { container, getByTestId } = render(MessageArea, {
				messages: twoTurnMessages(),
				conversationId: "conv-jump-to-latest-grew",
				isThinkingActive: false,
			});
			const scrollContainer = container.querySelector(
				".scroll-container",
			) as HTMLDivElement;
			let scrollHeight = 1200;
			Object.defineProperty(scrollContainer, "clientHeight", {
				configurable: true,
				value: 400,
			});
			Object.defineProperty(scrollContainer, "scrollHeight", {
				configurable: true,
				get: () => scrollHeight,
			});
			// The opening jump lands; the reader is at the live edge.
			await waitFor(() => expect(scrollContainer.scrollTop).toBe(1200));
			scrollContainer.scrollTop = 800;
			await fireEvent.scroll(scrollContainer);

			// A reply the thread does not follow grows far below the reader, who
			// scrolls down to read on and stops short of its end.
			scrollHeight = 2400;
			scrollContainer.scrollTop = 1500;
			await fireEvent.scroll(scrollContainer);

			expect(
				await waitFor(() => getByTestId("jump-to-latest-button")),
			).toBeInTheDocument();
		});

		it('does not show the "jump to latest" button before any scroll has happened', () => {
			const { queryByTestId } = render(MessageArea, {
				messages: twoTurnMessages(),
				conversationId: "conv-jump-to-latest-initial",
			});

			expect(queryByTestId("jump-to-latest-button")).not.toBeInTheDocument();
		});
	});

	describe("scroll restore race across a fast conversation switch", () => {
		function scrollKey(conversationId: string): string {
			return `alfyai-chat-scroll:${conversationId}`;
		}

		// A plain `waitFor(() => expect(...).not.toBe(500))` would return the
		// instant the assertion is true even once — including before the stale
		// write has had a chance to land — so it could never actually catch a
		// DELAYED incorrect write. Draining a real macrotask (setTimeout)
		// guarantees every microtask already queued (both restores' `tick()`
		// continuations and the mocked, synchronous-on-invocation
		// requestAnimationFrame callbacks they schedule) has run first, so the
		// single assertion taken afterward reflects the fully-settled state.
		function flushPendingRestores(): Promise<void> {
			return new Promise((resolve) => setTimeout(resolve, 0));
		}

		afterEach(() => {
			sessionStorage.clear();
		});

		it("does not apply the previous conversation's saved scroll position to the one now showing", async () => {
			// conv-a has a saved position from a prior visit; conv-b (a
			// conversation switched to before conv-a's own restore lands) has
			// none, so any write of 500 onto it can only be conv-a's leaked
			// value — there is no legitimate reason for conv-b to ever show it.
			sessionStorage.setItem(scrollKey("conv-race-a"), "500");

			const { container, rerender } = render(MessageArea, {
				messages: [],
				conversationId: "conv-race-a",
				isThinkingActive: false,
			});
			const scrollContainer = container.querySelector(
				".scroll-container",
			) as HTMLDivElement;

			// Switch to conv-b immediately, before conv-a's own restore (which
			// awaits a tick before writing scrollTop) has a chance to land —
			// simulating a conversation switch that arrives within one frame of
			// a reload's restore. Deliberately not awaited, matching this file's
			// existing "fire another update before the first settles" idiom.
			void rerender({
				messages: [],
				conversationId: "conv-race-b",
				isThinkingActive: false,
			});

			await flushPendingRestores();

			// conv-a's stale in-flight restore must never write conv-a's saved
			// position into what is now conv-b's view.
			expect(scrollContainer.scrollTop).not.toBe(500);
		});
	});
});

describe("MessageArea's older messages", () => {
	const messages: ChatMessage[] = [
		{ id: "user-2", role: "user", content: "Second question", timestamp: 2 },
		{
			id: "assistant-2",
			role: "assistant",
			content: "Second answer",
			timestamp: 3,
		},
	];
	const older: ChatMessage[] = [
		{ id: "user-1", role: "user", content: "First question", timestamp: 0 },
		{
			id: "assistant-1",
			role: "assistant",
			content: "First answer",
			timestamp: 1,
		},
	];

	it("draws the load-older control only while the window has more before it", async () => {
		const view = render(MessageArea, {
			messages,
			conversationId: "conv-older",
			hasMoreMessages: true,
		});

		expect(
			view.getByRole("button", { name: "Load older messages" }),
		).toBeInTheDocument();

		await view.rerender({
			messages,
			conversationId: "conv-older",
			hasMoreMessages: false,
		});

		expect(
			view.queryByRole("button", { name: "Load older messages" }),
		).toBeNull();
	});

	it("turns the control off while the older page is on its way", () => {
		const view = render(MessageArea, {
			messages,
			conversationId: "conv-older",
			hasMoreMessages: true,
			olderMessagesLoading: true,
		});

		expect(
			view.getByRole("button", { name: "Load older messages" }),
		).toBeDisabled();
	});

	it("says the older page failed and offers the control again", () => {
		const view = render(MessageArea, {
			messages,
			conversationId: "conv-older",
			hasMoreMessages: true,
			olderMessagesFailed: true,
		});

		expect(view.getByRole("alert")).toHaveTextContent(
			"Couldn't load older messages. Try again.",
		);
		expect(
			view.getByRole("button", { name: "Load older messages" }),
		).toBeEnabled();
	});

	it("keeps the reader's place when older messages are prepended", async () => {
		// jsdom lays nothing out: the thread's height is what this test says it is.
		let scrollHeight = 1000;
		const onLoadOlderMessages = vi.fn(async () => {
			// The page's answer arrives: the older page joins the top of the list,
			// which grows the thread by its height.
			scrollHeight = 1400;
			await view.rerender({
				messages: [...older, ...messages],
				conversationId: "conv-older",
				hasMoreMessages: true,
				olderMessagesPrependVersion: 1,
				onLoadOlderMessages,
			});
		});

		// The queries come from `render` itself: its concrete query types make
		// `getByRole` a `HTMLElement`, not the bare `Query` union.
		const view = render(MessageArea, {
			messages,
			conversationId: "conv-older",
			hasMoreMessages: true,
			onLoadOlderMessages,
		});
		const { container, getByRole } = view;
		const scrollContainer = container.querySelector(
			".scroll-container",
		) as HTMLDivElement;
		Object.defineProperty(scrollContainer, "clientHeight", {
			configurable: true,
			value: 500,
		});
		Object.defineProperty(scrollContainer, "scrollHeight", {
			configurable: true,
			get: () => scrollHeight,
		});
		// Reading the button at the top of the thread: the older page arrives above
		// the message in view, so the view must move by the height it added.
		scrollContainer.scrollTop = 0;
		await fireEvent.scroll(scrollContainer);

		await fireEvent.click(getByRole("button", { name: "Load older messages" }));

		await waitFor(() => expect(scrollContainer.scrollTop).toBe(400));
	});
});

describe("MessageArea: read aloud's focus requests", () => {
	const VIEWPORT = {
		top: 0,
		left: 0,
		right: 800,
		bottom: 600,
		width: 800,
		height: 600,
		x: 0,
		y: 0,
		toJSON: () => ({}),
	} as DOMRect;
	const rectAt =
		(top: number, height = 40) =>
		() =>
			({
				top,
				bottom: top + height,
				left: 20,
				right: 300,
				width: 280,
				height,
				x: 20,
				y: top,
				toJSON: () => ({}),
			}) as DOMRect;

	async function mount(composerHeight = 100) {
		const messages: ChatMessage[] = [
			{
				id: "user-focus",
				role: "user",
				content: "Read me the recipe",
				timestamp: Date.now(),
			},
			{
				id: "assistant-focus",
				role: "assistant",
				content: "Mix the flour well.",
				timestamp: Date.now(),
			},
		];
		const view = render(MessageArea, {
			messages,
			conversationId: "conv-focus",
			composerHeight,
		});
		const scroll = view.container.querySelector(
			".scroll-container",
		) as HTMLDivElement;
		Object.defineProperty(scroll, "clientHeight", {
			configurable: true,
			value: 600,
		});
		Object.defineProperty(scroll, "scrollHeight", {
			configurable: true,
			value: 3000,
		});
		vi.spyOn(scroll, "getBoundingClientRect").mockReturnValue(VIEWPORT);
		// The thread's own jump to its end on load comes a few frames later: let it land first.
		await new Promise((resolve) => setTimeout(resolve, 120));
		return { ...view, scroll };
	}

	beforeEach(() => {
		// Reduced motion: the damped follow writes its target at once.
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query.includes("reduce"),
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		}));
	});

	afterEach(() => {
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("centres a focus request above the composer", async () => {
		const { scroll } = await mount(100);
		scroll.scrollTop = 1000;
		requestThreadFocus(rectAt(900), "center");
		// The sentence's centre (920) goes to the middle of the 500 px above the composer.
		await waitFor(() => expect(scroll.scrollTop).toBe(1000 + 920 - 250));
		requestThreadFocus(rectAt(-2000), "center");
		await waitFor(() => expect(scroll.scrollTop).toBe(0));
	});

	it("a reveal request leaves a visible sentence alone", async () => {
		const { scroll } = await mount(100);
		scroll.scrollTop = 1000;
		requestThreadFocus(rectAt(100), "reveal");
		await tick();
		expect(scroll.scrollTop).toBe(1000);
		// Behind the composer is not visible: it is brought up.
		requestThreadFocus(rectAt(520), "reveal");
		await waitFor(() => expect(scroll.scrollTop).toBe(1000 + 540 - 250));
	});

	it("a reader at the bottom follows the player down; a reader scrolled up stays", async () => {
		const bottom = await mount(100);
		bottom.scroll.scrollTop = 3000 - 600;
		await bottom.rerender({ composerHeight: 160 });
		await tick();
		expect(bottom.scroll.scrollTop).toBe(3000 - 600 + 60);
		bottom.unmount();

		const up = await mount(100);
		up.scroll.scrollTop = 1000;
		await up.rerender({ composerHeight: 220 });
		await tick();
		expect(up.scroll.scrollTop).toBe(1000);
	});
});
