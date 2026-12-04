// @vitest-environment jsdom
// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubLayoutForSpotlight } from "$lib/actions/spotlight.test-helpers";
import type { AvailableModelsResponse } from "$lib/client/api/models";
import { getPendingMemoryNotes } from "$lib/client/conversation-session";
import type { PendingAttachment } from "$lib/server/services/knowledge/types";
import type { AttachmentReadinessSnapshot } from "$lib/shared/attachment-readiness";
import type { DocumentExtractionJobDTO } from "$lib/shared/extraction-status";
import { getAcceptAttribute } from "$lib/shared/file-types";
import { requestComposerQuote } from "$lib/stores/composer-quote";
import { selectedModel, sendWithEnter, uiLanguage } from "$lib/stores/settings";
import {
	pendingSpotlight,
	requestSpotlight,
	spotlightRequest,
} from "$lib/stores/spotlight";
import { clearToasts, dismissToast, toasts } from "$lib/stores/toast";
import { currentConversationId } from "$lib/stores/ui";
import {
	resetDisabledFileTypeIds,
	setDisabledFileTypeIds,
} from "$lib/stores/upload-format-gate";
import {
	resetMaxFileUploadSize,
	setMaxFileUploadSize,
} from "$lib/stores/upload-limits";
import MessageInput from "./MessageInput.svelte";
import MessageInputWrapper from "./MessageInputWrapper.test.svelte";

type UploadDoneResult =
	| {
			success: true;
			attachment: PendingAttachment;
			extraction?: DocumentExtractionJobDTO | null;
	  }
	| { success: false; fileName: string; error: string };

type UploadFilesPayload = {
	files: File[];
	conversationId: string;
	done: (result: UploadDoneResult, index?: number) => void;
};

function completeUpload(
	doneCallback: ((result: UploadDoneResult) => void) | null,
	result: UploadDoneResult,
) {
	if (!doneCallback) {
		throw new Error("Upload completion callback was not registered.");
	}
	doneCallback(result);
}

function getRegisteredUpload(
	uploadFn: ((files: FileList | null) => Promise<void>) | null,
): (files: FileList | null) => Promise<void> {
	if (!uploadFn) {
		throw new Error("Upload function was not registered.");
	}
	return uploadFn;
}

function spyOnScrollIntoView() {
	const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
	if (!originalScrollIntoView) {
		Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
			configurable: true,
			value: vi.fn(),
		});
	}
	const spy = vi
		.spyOn(HTMLElement.prototype, "scrollIntoView")
		.mockImplementation(() => undefined);

	return {
		spy,
		restore() {
			spy.mockRestore();
			if (!originalScrollIntoView) {
				Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
			}
		},
	};
}

const fetchKnowledgeLibraryMock = vi.hoisted(() => vi.fn());
const discoverSkillsMock = vi.hoisted(() => vi.fn());
const setConversationMemoryIncognitoMock = vi.hoisted(() => vi.fn());
const fetchConversationMarkdownExportMock = vi.hoisted(() => vi.fn());
const fetchActiveCapabilitiesMock = vi.hoisted(() => vi.fn());
const addMemoryNoteMock = vi.hoisted(() => vi.fn());
const saveBlobAsDownloadMock = vi.hoisted(() => vi.fn());
const gotoMock = vi.hoisted(() => vi.fn());
const recordComposerCommandUsedMock = vi.hoisted(() => vi.fn());
// Baked-in default (not just a per-test mockResolvedValue) so every describe
// block in this file gets a resolved value even without its own setup —
// vi.clearAllMocks() clears call history but not a mockImplementation set at
// creation, so this survives across the whole file's describe blocks.
const fetchAvailableModelsMock = vi.hoisted(() =>
	vi.fn(
		async (): Promise<AvailableModelsResponse> => ({
			providers: [],
			modelAliases: {},
		}),
	),
);

const fetchExtractionStatusMock = vi.hoisted(() =>
	vi.fn(
		async (
			_artifactIds: string[],
		): Promise<{
			jobs: DocumentExtractionJobDTO[];
			readiness: AttachmentReadinessSnapshot[];
		}> => ({ jobs: [], readiness: [] }),
	),
);
const retryExtractionMock = vi.hoisted(() => vi.fn());
const cancelExtractionMock = vi.hoisted(() => vi.fn());

vi.mock("$lib/client/api/knowledge", () => ({
	fetchKnowledgeLibrary: fetchKnowledgeLibraryMock,
	fetchExtractionStatus: fetchExtractionStatusMock,
	retryExtraction: retryExtractionMock,
	cancelExtraction: cancelExtractionMock,
}));

// ADR-0061 — the composer's thinking toggle looks up the selected model's
// `supportsReasoningControls` flag through the same list the composer
// uses. Defaults to an empty provider list (so the toggle defaults to
// visible); individual tests override this to exercise the hidden case.
vi.mock("$lib/client/api/models", async (importOriginal) => ({
	...(await importOriginal<typeof import("$lib/client/api/models")>()),
	fetchAvailableModels: fetchAvailableModelsMock,
}));

vi.mock("$lib/client/api/skills", () => ({
	discoverSkills: discoverSkillsMock,
}));

vi.mock("$lib/client/api/conversations", () => ({
	setConversationMemoryIncognito: setConversationMemoryIncognitoMock,
	fetchConversationMarkdownExport: fetchConversationMarkdownExportMock,
}));

// Issue 7.4 fix pass — MessageInput no longer imports checkCloudWarning/
// ackCloudConnector/setLocalDistill itself (that gate now lives at the page
// level, driven into this component via the `beforeSend` prop — see the
// "MessageInput send gate (beforeSend contract)" describe block below and
// src/routes/(app)/chat/[conversationId]/page-runtime.test.ts for the
// full check+modal+ack/cancel scenarios). Only the capability *list* fetch
// remains local to this component.
vi.mock("$lib/client/api/connections", () => ({
	fetchActiveCapabilities: fetchActiveCapabilitiesMock,
}));

const memoryOperationRead = vi.hoisted(() => vi.fn());
vi.mock("$lib/client/api/memory", () => ({
	fetchMemoryOperationByRequest: memoryOperationRead,
}));
vi.mock("$lib/client/api/memory-notes", () => ({
	addMemoryNote: addMemoryNoteMock,
}));

vi.mock("$lib/client/api/settings", () => ({
	saveBlobAsDownload: saveBlobAsDownloadMock,
}));

vi.mock("$app/navigation", () => ({
	goto: gotoMock,
}));

vi.mock("$lib/client/composer-command-analytics", () => ({
	recordComposerCommandUsed: recordComposerCommandUsedMock,
}));

// Everyday redesign — the "+" menu holds everything the composer can do that
// is not one of the three resting icons. Tests that reach one of those
// controls open it first.
async function openComposerMenu(
	getByTestId: (id: string) => HTMLElement,
): Promise<HTMLElement> {
	await fireEvent.click(getByTestId("composer-tools-trigger"));
	return getByTestId("composer-tools-menu");
}

describe("MessageInput", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		selectedModel.set("model1");
		resetMaxFileUploadSize();
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		addMemoryNoteMock.mockResolvedValue({ id: "item-1", statement: "" });
		fetchConversationMarkdownExportMock.mockResolvedValue({
			markdown: "# Conversation\n",
			filename: "conversation.md",
		});
		gotoMock.mockResolvedValue(undefined);
	});

	it("renders correctly", () => {
		const { getByPlaceholderText } = render(MessageInput);
		expect(getByPlaceholderText("Type a message...")).toBeDefined();
	});

	it("disables send button when input is empty", () => {
		const { getByLabelText } = render(MessageInput);
		const button = getByLabelText("Send message") as HTMLButtonElement;

		expect(button.disabled).toBe(true);
	});

	it("enables send button when input has text", async () => {
		const { getByPlaceholderText, getByLabelText } = render(MessageInput);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const button = getByLabelText("Send message") as HTMLButtonElement;

		await fireEvent.input(input, { target: { value: "Hello" } });
		expect(button.disabled).toBe(false);
	});

	it("renders typed URLs as clickable blank-tab links without replacing the textarea", async () => {
		const { getByPlaceholderText, getByRole, getByTestId } =
			render(MessageInput);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, {
			target: { value: "Read https://example.com/report and www.example.org" },
		});

		const secureLink = getByRole("link", {
			name: "https://example.com/report",
		});
		expect(secureLink).toHaveAttribute("href", "https://example.com/report");
		expect(secureLink).toHaveAttribute("target", "_blank");
		expect(secureLink.getAttribute("rel")).toContain("noopener");
		expect(secureLink.getAttribute("rel")).toContain("noreferrer");

		const bareLink = getByRole("link", { name: "www.example.org" });
		expect(bareLink).toHaveAttribute("href", "https://www.example.org");
		expect(input.value).toBe(
			"Read https://example.com/report and www.example.org",
		);
		expect(input).toHaveClass("composer-textarea--link-overlay-active");

		// The clipped viewport (the test id) must never move: it matches the
		// textarea's box, and only its inner content layer follows the scroll.
		// Moving the clipping box itself is what blanked a scrolled composer.
		const viewport = getByTestId("composer-link-overlay");
		const highlights = viewport.querySelector<HTMLElement>(
			".composer-link-highlights",
		);
		if (!highlights) throw new Error("link highlight content layer missing");
		expect(highlights.parentElement).toBe(viewport);
		expect(highlights).toHaveTextContent(
			"Read https://example.com/report and www.example.org",
		);
		expect(viewport.style.transform).toBe("");
		expect(highlights.style.transform).toBe("translateY(-0px)");

		input.scrollTop = 120;
		await fireEvent.scroll(input);

		expect(viewport.style.transform).toBe("");
		expect(highlights.style.transform).toBe("translateY(-120px)");

		// The viewport width follows the textarea's client box, not its border
		// box: a scrollbar that appears takes space from the real text and the
		// mirrored lines must lose the same space. jsdom has no layout, so pin
		// the measurement path by handing the handler a client width.
		Object.defineProperty(input, "clientWidth", {
			configurable: true,
			value: 444,
		});
		await fireEvent.scroll(input);
		expect(viewport.style.width).toBe("444px");
	});

	// Was "from the composer tools toggle", which the "+" menu no longer has.
	// The chip is the part that survived the switch's removal, so it is the
	// part this now exercises: `/web` raises it, and it is what carries the
	// force onto the message.
	it("sends one-turn Web search from the chip the /web command raises", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			onSend: sendSpy,
		});

		const commandInput = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(commandInput, { target: { value: "/web" } });
		await fireEvent.keyDown(commandInput, { key: "Enter", shiftKey: false });

		expect(
			getByRole("button", { name: "Remove Web search" }),
		).toBeInTheDocument();
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Find current SvelteKit release notes" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Find current SvelteKit release notes",
				forceWebSearch: true,
			}),
		);
	});

	it("selects an Atlas profile from composer tools and sends an Atlas turn", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			onSend: sendSpy,
			atlasAvailability: { enabled: true, configured: true },
		});

		await fireEvent.click(getByRole("button", { name: "Open composer tools" }));
		await fireEvent.click(getByRole("menuitem", { name: "Atlas report" }));
		const pickerSurface = getByRole("region", {
			name: "Choose an Atlas profile",
		});
		expect(pickerSurface).toHaveTextContent(
			"Deeper reports take more time and sources.",
		);
		expect(pickerSurface).toHaveTextContent(
			"A concise snapshot with key takeaways and a handful of sources.",
		);
		expect(pickerSurface).toHaveTextContent("~30+ min");
		const profilePicker = within(pickerSurface).getByRole("listbox", {
			name: "Atlas profile",
		});
		await fireEvent.click(
			within(profilePicker).getByRole("option", {
				name: "In-Depth",
			}),
		);

		// Chips redesign: one row for everything, and the Atlas profile moved
		// out of the SHOUTED label and into the muted meta clause.
		const chipRow = getByRole("list", { name: "Attached to this message" });
		expect(chipRow).toHaveTextContent("Atlas");
		expect(chipRow).toHaveTextContent("In-Depth · ~10-20 min");
		expect(chipRow.querySelector('[data-chip-kind="atlas"]')).not.toBeNull();

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Research SvelteKit load invalidation" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Research SvelteKit load invalidation",
				atlasMode: true,
				atlasProfile: "in-depth",
				atlasAction: "create",
				clientAtlasTurnId: expect.stringMatching(/^atlas-/),
			}),
		);
	});

	it("localizes the Atlas profile picker in Hungarian", async () => {
		uiLanguage.set("hu");
		const { getByRole } = render(MessageInput, {
			atlasAvailability: { enabled: true, configured: true },
		});

		await fireEvent.click(
			getByRole("button", { name: "Szerkesztőeszközök megnyitása" }),
		);
		await fireEvent.click(getByRole("menuitem", { name: "Atlas jelentés" }));

		const pickerSurface = getByRole("region", {
			name: "Válassz Atlas profilt",
		});
		expect(pickerSurface).toHaveTextContent(
			"A mélyebb jelentések több időt és forrást igényelnek.",
		);
		expect(pickerSurface).toHaveTextContent("Részletes");
		expect(pickerSurface).toHaveTextContent("~10-20 perc");
		expect(pickerSurface).toHaveTextContent(
			"Kiegyensúlyozott szélesség és részletesség",
		);
	});

	it("shows a localized disabled Atlas explanation when availability is incomplete", async () => {
		const { getByRole } = render(MessageInput, {
			atlasAvailability: {
				enabled: true,
				configured: false,
				reason: "Atlas requires web search before it can start.",
			},
		});

		await fireEvent.click(getByRole("button", { name: "Open composer tools" }));
		const atlasButton = getByRole("menuitem", { name: "Atlas unavailable" });

		expect(atlasButton).toBeDisabled();
		expect(atlasButton).toHaveAttribute(
			"title",
			"Atlas requires web search before it can start.",
		);
	});

	it("removes the Atlas chip before send", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole, queryByText } = render(
			MessageInput,
			{
				onSend: sendSpy,
				atlasAvailability: { enabled: true, configured: true },
			},
		);

		await fireEvent.click(getByRole("button", { name: "Open composer tools" }));
		await fireEvent.click(getByRole("menuitem", { name: "Atlas report" }));
		await fireEvent.click(
			within(getByRole("listbox", { name: "Atlas profile" })).getByRole(
				"option",
				{ name: "Overview" },
			),
		);
		await fireEvent.click(getByRole("button", { name: "Remove Atlas" }));
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Just chat" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(queryByText("Overview · ~2-5 min")).toBeNull();
		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Just chat",
				atlasMode: false,
				atlasProfile: null,
			}),
		);
	});

	it("opens the command tray for a slash command when the registry flag is enabled", async () => {
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "/" },
		});

		expect(
			getByRole("listbox", { name: "Composer commands" }),
		).toBeInTheDocument();
		expect(getByRole("option", { name: /\/model/i })).toBeInTheDocument();
	});

	it("keeps the command tray mounted in a closing state on Escape", async () => {
		const { getByPlaceholderText, getByRole, queryByRole } = render(
			MessageInput,
			{
				composerCommandRegistryEnabled: true,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/" } });
		expect(getByRole("listbox", { name: "Composer commands" })).toHaveAttribute(
			"data-state",
			"open",
		);

		await fireEvent.keyDown(input, { key: "Escape" });

		expect(getByRole("listbox", { name: "Composer commands" })).toHaveAttribute(
			"data-state",
			"closing",
		);

		await fireEvent.animationEnd(
			getByRole("listbox", { name: "Composer commands" }),
		);

		expect(queryByRole("listbox", { name: "Composer commands" })).toBeNull();
	});

	it("selects /web before sending a one-turn Web search", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			onSend: sendSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/web" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		expect(sendSpy).not.toHaveBeenCalled();
		expect(input.value).toBe("");

		await fireEvent.input(input, { target: { value: "Find the latest docs" } });
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Find the latest docs",
				forceWebSearch: true,
			}),
		);
	});

	it("toggles thinking off via /think and sends the updated toggle", async () => {
		const sendSpy = vi.fn();
		const reasoningDepthChangeSpy = vi.fn();
		const { getByPlaceholderText, getByRole, rerender } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			onSend: sendSpy,
			reasoningDepth: "thorough",
			onReasoningDepthChange: reasoningDepthChangeSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/think" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		// /think no longer opens a picker (ADR-0061) — it flips the toggle
		// directly and clears the composer input.
		expect(input.value).toBe("");
		expect(reasoningDepthChangeSpy).toHaveBeenCalledWith("quick");

		await rerender({
			composerCommandRegistryEnabled: true,
			onSend: sendSpy,
			reasoningDepth: "quick",
			onReasoningDepthChange: reasoningDepthChangeSpy,
		});
		await fireEvent.input(input, {
			target: { value: "Answer quickly" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Answer quickly",
				reasoningDepth: "quick",
			}),
		);
	});

	it("still honors the legacy /depth alias, hidden from the browsable tray", async () => {
		const reasoningDepthChangeSpy = vi.fn();
		const { getByPlaceholderText, queryByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			reasoningDepth: "thorough",
			onReasoningDepthChange: reasoningDepthChangeSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		// Typing a partial prefix never surfaces the alias.
		await fireEvent.input(input, { target: { value: "/dep" } });
		expect(queryByRole("option", { name: /\/depth/i })).toBeNull();

		// Typed out in full, it still resolves and flips the toggle.
		await fireEvent.input(input, { target: { value: "/depth" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		expect(input.value).toBe("");
		expect(reasoningDepthChangeSpy).toHaveBeenCalledWith("quick");
	});

	it("sets thinking on/off explicitly via /quick and /thorough", async () => {
		const reasoningDepthChangeSpy = vi.fn();
		const { getByPlaceholderText } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			reasoningDepth: "thorough",
			onReasoningDepthChange: reasoningDepthChangeSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/quick" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
		expect(reasoningDepthChangeSpy).toHaveBeenCalledWith("quick");

		await fireEvent.input(input, { target: { value: "/thorough" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
		expect(reasoningDepthChangeSpy).toHaveBeenCalledWith("thorough");
	});

	it("opens $ skill discovery mode from /skill instead of a coming-soon message", async () => {
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/skill" } });
		await fireEvent.click(getByRole("option", { name: /\/skill/i }));

		expect(input.value).toBe("$");
		await waitFor(() => {
			expect(discoverSkillsMock).toHaveBeenCalled();
		});
	});

	it("starts a new conversation via /new", async () => {
		const { getByPlaceholderText } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/new" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		await waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith("/");
		});
	});

	it.each([false, "stale"])(
		"/new requests explicit settlement even when Stop is hidden and honors %s veto",
		async (result) => {
			const permit = { isCurrent: () => false, release: vi.fn() };
			const onStop = vi.fn(async () =>
				result === false ? (false as const) : permit,
			);
			const view = render(MessageInput, {
				composerCommandRegistryEnabled: true,
				isGenerating: false,
				canStopStreaming: false,
				onStop,
			});
			const input = view.getByPlaceholderText("Type a message...");
			await fireEvent.input(input, { target: { value: "/new" } });
			await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
			await waitFor(() =>
				expect(onStop).toHaveBeenCalledWith({ purpose: "navigate" }),
			);
			expect(gotoMock).not.toHaveBeenCalled();
			if (result === "stale") expect(permit.release).toHaveBeenCalledOnce();
		},
	);

	it("ordinary Stop passes no navigation intent", async () => {
		const onStop = vi.fn();
		const view = render(MessageInput, {
			isGenerating: true,
			canStopStreaming: true,
			onStop,
		});
		await fireEvent.click(view.getByRole("button", { name: "Stop" }));
		expect(onStop).toHaveBeenCalledExactlyOnceWith();
	});

	// Reviewer report — "I want /remember to be a feature" opened the command
	// tray, and Enter then saved a memory note instead of sending the
	// sentence. A slash only starts a command at the very start of the
	// composer text.
	it("treats a slash command typed mid-sentence as ordinary text", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole, queryByRole } = render(
			MessageInput,
			{
				composerCommandRegistryEnabled: true,
				onSend: sendSpy,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, {
			target: { value: "I want /remember to be a feature" },
		});

		expect(queryByRole("listbox", { name: "Composer commands" })).toBeNull();

		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
		expect(addMemoryNoteMock).not.toHaveBeenCalled();
		expect(input.value).toBe("I want /remember to be a feature");

		await fireEvent.click(getByRole("button", { name: "Send message" }));
		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "I want /remember to be a feature",
			}),
		);
	});

	it("still opens the tray for a slash command that opens the composer text", async () => {
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/remember oat milk" } });

		expect(
			getByRole("listbox", { name: "Composer commands" }),
		).toBeInTheDocument();

		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		expect(input.value).toBe("");
		await waitFor(() => {
			expect(addMemoryNoteMock).toHaveBeenCalledWith(
				"oat milk",
				expect.objectContaining({ requestId: expect.any(String) }),
			);
		});
	});

	it("saves a note via /remember and prompts for text when none is typed", async () => {
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		// No note text yet: selecting it is a no-op with a hint, not a save.
		await fireEvent.input(input, { target: { value: "/remember" } });
		await fireEvent.click(getByRole("option", { name: /\/remember/i }));
		expect(addMemoryNoteMock).not.toHaveBeenCalled();
		expect(input.value).toBe("/remember");

		await fireEvent.input(input, {
			target: { value: "/remember I prefer dark mode" },
		});
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		expect(input.value).toBe("");
		await waitFor(() => {
			expect(addMemoryNoteMock).toHaveBeenCalledWith(
				"I prefer dark mode",
				expect.objectContaining({ requestId: expect.any(String) }),
			);
		});
	});

	it("downloads the conversation as Markdown via /export", async () => {
		const { getByPlaceholderText } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			conversationId: "conv-1",
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/export" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		await waitFor(() => {
			expect(fetchConversationMarkdownExportMock).toHaveBeenCalledWith(
				"conv-1",
			);
		});
		await waitFor(() => {
			expect(saveBlobAsDownloadMock).toHaveBeenCalledWith(
				expect.any(Blob),
				"conversation.md",
			);
		});
	});

	it("reports a command to analytics once, with the conversation id, only when it runs", async () => {
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			conversationId: "conv-1",
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		// A required-argument no-op is never counted.
		await fireEvent.input(input, { target: { value: "/remember" } });
		await fireEvent.click(getByRole("option", { name: /\/remember/i }));
		expect(recordComposerCommandUsedMock).not.toHaveBeenCalled();

		await fireEvent.input(input, {
			target: { value: "/remember I prefer dark mode" },
		});
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		expect(recordComposerCommandUsedMock).toHaveBeenCalledTimes(1);
		expect(recordComposerCommandUsedMock).toHaveBeenCalledWith(
			"remember",
			"conv-1",
		);
	});

	it("reports /skill discovery to analytics with the conversation id", async () => {
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			conversationId: "conv-1",
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/skill" } });
		await fireEvent.click(getByRole("option", { name: /\/skill/i }));

		expect(recordComposerCommandUsedMock).toHaveBeenCalledWith(
			"skill",
			"conv-1",
		);
	});

	it("shows the /document and /remember argument placeholders in the tray", async () => {
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/document" } });
		expect(getByRole("option", { name: /\/document/i })).toHaveTextContent(
			"Search library documents",
		);

		await fireEvent.input(input, { target: { value: "/remember" } });
		expect(getByRole("option", { name: /\/remember/i })).toHaveTextContent(
			"What should I remember?",
		);
	});

	it("localizes the argument placeholders with the rest of the tray", async () => {
		uiLanguage.set("hu");
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText("Írj üzenetet...");

		await fireEvent.input(input, { target: { value: "/remember" } });
		expect(getByRole("option", { name: /\/remember/i })).toHaveTextContent(
			"Mire emlékezzek?",
		);
	});

	it("runs the /compact command without sending a chat message", async () => {
		const sendSpy = vi.fn();
		const compactSpy = vi.fn();
		const { getByPlaceholderText } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			onSend: sendSpy,
			onCompact: compactSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/compact" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		expect(sendSpy).not.toHaveBeenCalled();
		expect(compactSpy).toHaveBeenCalledTimes(1);
		expect(input.value).toBe("");
	});

	it("clears the Web search force flag after sending", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			onSend: sendSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/web" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
		await fireEvent.input(input, {
			target: { value: "Find current release notes" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		await fireEvent.input(input, { target: { value: "No search this time" } });
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenNthCalledWith(
			1,
			expect.objectContaining({ forceWebSearch: true }),
		);
		expect(sendSpy).toHaveBeenNthCalledWith(
			2,
			expect.objectContaining({ forceWebSearch: false }),
		);
	});

	it("announces the active command row while navigating the tray", async () => {
		// Addressed by test id, not by role: the composer now carries a second
		// polite region for extraction status, and `getByRole("status")` would
		// be ambiguous rather than wrong.
		const { getByPlaceholderText, getByTestId } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/" } });

		expect(getByTestId("composer-command-announcer")).toHaveTextContent(
			"Active command: /model Model",
		);
		await fireEvent.keyDown(input, { key: "ArrowDown" });

		expect(getByTestId("composer-command-announcer")).toHaveTextContent(
			"Active command: /style Style",
		);
	});

	it("scrolls the active slash command option into view while navigating the tray with arrow keys", async () => {
		const { spy, restore } = spyOnScrollIntoView();
		try {
			const { getByPlaceholderText, getByRole } = render(MessageInput, {
				composerCommandRegistryEnabled: true,
			});
			const input = getByPlaceholderText(
				"Type a message...",
			) as HTMLTextAreaElement;

			await fireEvent.input(input, { target: { value: "/" } });
			spy.mockClear();
			await fireEvent.keyDown(input, { key: "ArrowDown" });

			expect(getByRole("option", { name: /\/style/i })).toHaveAttribute(
				"aria-selected",
				"true",
			);
			expect(spy).toHaveBeenCalledWith({
				block: "nearest",
				inline: "nearest",
			});

			spy.mockClear();
			await fireEvent.keyDown(input, { key: "ArrowUp" });

			expect(getByRole("option", { name: /\/model/i })).toHaveAttribute(
				"aria-selected",
				"true",
			);
			expect(spy).toHaveBeenCalledWith({
				block: "nearest",
				inline: "nearest",
			});
		} finally {
			restore();
		}
	});

	it("consumes only the active command token and preserves surrounding text", async () => {
		const { getByPlaceholderText } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, {
			target: { value: "/web now please" },
		});
		input.setSelectionRange(4, 4);
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });

		expect(input.value).toBe(" now please");
	});

	it("opens dollar skill discovery without triggering on prices", async () => {
		discoverSkillsMock.mockResolvedValue([
			{
				id: "skill-1",
				ownership: "user",
				displayName: "Interview coach",
				description: "Practice interview answers.",
				activationExamples: ["interview me"],
				enabled: true,
			},
		]);
		const { getByPlaceholderText, queryByRole, findByRole } = render(
			MessageInput,
			{
				composerCommandRegistryEnabled: true,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "It costs $12" } });
		expect(queryByRole("listbox", { name: "Composer commands" })).toBeNull();

		await fireEvent.input(input, { target: { value: "$interview" } });
		expect(
			await findByRole("option", { name: /Interview coach/i }),
		).toBeInTheDocument();
		expect(discoverSkillsMock).toHaveBeenCalledWith("interview");
	});

	it("scrolls the active skill discovery option into view while navigating the tray", async () => {
		discoverSkillsMock.mockResolvedValue([
			{
				id: "skill-1",
				ownership: "user",
				displayName: "Interview coach",
				description: "Practice interview answers.",
				activationExamples: [],
				enabled: true,
			},
			{
				id: "skill-2",
				ownership: "user",
				displayName: "Research planner",
				description: "Plan source-backed research.",
				activationExamples: [],
				enabled: true,
			},
		]);
		const { spy, restore } = spyOnScrollIntoView();
		try {
			const { getByPlaceholderText, findByRole } = render(MessageInput, {
				composerCommandRegistryEnabled: true,
			});
			const input = getByPlaceholderText(
				"Type a message...",
			) as HTMLTextAreaElement;

			await fireEvent.input(input, { target: { value: "$research" } });
			await findByRole("option", { name: /Interview coach/i });
			spy.mockClear();
			await fireEvent.keyDown(input, { key: "ArrowDown" });

			expect(
				await findByRole("option", { name: /Research planner/i }),
			).toHaveAttribute("aria-selected", "true");
			expect(spy).toHaveBeenCalledWith({
				block: "nearest",
				inline: "nearest",
			});
		} finally {
			restore();
		}
	});

	it("selects a discovered skill into pending state and preserves surrounding text", async () => {
		discoverSkillsMock.mockResolvedValue([
			{
				id: "skill-1",
				ownership: "user",
				displayName: "Interview coach",
				description: "Practice interview answers.",
				activationExamples: ["interview me"],
				enabled: true,
			},
		]);
		const sendSpy = vi.fn();
		const draftSpy = vi.fn();
		const { getByPlaceholderText, findByRole, getByRole, getByText } = render(
			MessageInput,
			{
				composerCommandRegistryEnabled: true,
				onSend: sendSpy,
				onDraftChange: draftSpy,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, {
			target: { value: "Please $interview this answer" },
		});
		input.setSelectionRange(17, 17);
		await fireEvent.keyDown(input, { key: "ArrowDown" });
		await fireEvent.click(
			await findByRole("option", { name: /Interview coach/i }),
		);

		expect(input.value).toBe("Please  this answer");
		expect(getByText("Interview coach")).toBeInTheDocument();
		// Chips redesign: the five per-feature lists became ONE row, and the
		// "USER SKILL" eyebrow became a sparkle. Kind is asserted on the chip
		// itself rather than on shouted text that no longer exists.
		const chipRow = getByRole("list", { name: "Attached to this message" });
		expect(within(chipRow).getByTestId("composer-chip-skill")).toBeDefined();
		expect(
			within(chipRow).getByTestId("composer-chip-skill").dataset.chipKind,
		).toBe("skill");
		expect(within(chipRow).queryByTestId("composer-chip-linked")).toBeNull();
		expect(draftSpy).toHaveBeenLastCalledWith(
			expect.objectContaining({
				pendingSkill: expect.objectContaining({
					id: "skill-1",
					ownership: "user",
					displayName: "Interview coach",
				}),
			}),
		);

		await fireEvent.click(getByRole("button", { name: "Send message" }));
		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Please  this answer",
				pendingSkill: expect.objectContaining({
					id: "skill-1",
					ownership: "user",
				}),
			}),
		);
	});

	it("shows variant kind and pack identity in skill discovery and send payloads", async () => {
		discoverSkillsMock.mockResolvedValue([
			{
				id: "variant-1",
				ownership: "user",
				skillKind: "skill_variant",
				baseSkillId: "system:research",
				baseSkillDisplayName: "Research Pack",
				displayName: "Research Pack, concise",
				description: "Use concise answers.",
				activationExamples: ["research concise"],
				enabled: true,
			},
		]);
		const sendSpy = vi.fn();
		const { getByPlaceholderText, findByRole, getByRole } = render(
			MessageInput,
			{
				composerCommandRegistryEnabled: true,
				onSend: sendSpy,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, {
			target: { value: "$research Summarize this" },
		});
		input.setSelectionRange(9, 9);
		await fireEvent.keyDown(input, { key: "ArrowDown" });
		expect(
			await findByRole("option", {
				name: /Research Pack, concise Skill Variant Use concise answers.*Based on Research Pack/i,
			}),
		).toBeInTheDocument();
		await fireEvent.click(
			await findByRole("option", { name: /Research Pack, concise/i }),
		);

		const chipRow = getByRole("list", { name: "Attached to this message" });
		expect(within(chipRow).getByTestId("composer-chip-skill")).toBeDefined();
		expect(chipRow).toHaveTextContent("Research Pack, concise");
		await fireEvent.click(getByRole("button", { name: "Send message" }));
		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				pendingSkill: expect.objectContaining({
					id: "variant-1",
					skillKind: "skill_variant",
					baseSkillId: "system:research",
					baseSkillDisplayName: "Research Pack",
				}),
			}),
		);
	});

	it("replaces the existing pending skill when another skill is selected", async () => {
		discoverSkillsMock
			.mockResolvedValueOnce([
				{
					id: "skill-1",
					ownership: "user",
					displayName: "Interview coach",
					description: "Practice interview answers.",
					activationExamples: [],
					enabled: true,
				},
			])
			.mockResolvedValueOnce([
				{
					id: "system:code-review",
					ownership: "system",
					displayName: "Code Review",
					description: "Review code.",
					activationExamples: [],
					enabled: true,
					published: true,
				},
			]);
		const { getByPlaceholderText, findByRole, queryByText, getByText } = render(
			MessageInput,
			{
				composerCommandRegistryEnabled: true,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "$interview First" } });
		input.setSelectionRange(10, 10);
		await fireEvent.keyDown(input, { key: "ArrowDown" });
		await fireEvent.click(
			await findByRole("option", { name: /Interview coach/i }),
		);
		expect(getByText("Interview coach")).toBeInTheDocument();

		await fireEvent.input(input, { target: { value: "$review First" } });
		input.setSelectionRange(7, 7);
		await fireEvent.keyDown(input, { key: "ArrowDown" });
		await fireEvent.click(await findByRole("option", { name: /Code Review/i }));

		expect(queryByText("Interview coach")).toBeNull();
		expect(getByText("Code Review")).toBeInTheDocument();
	});

	it("restores a pending skill draft chip without reopening discovery", () => {
		const { getByText, getByRole, queryByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			draftPendingSkill: {
				id: "skill-1",
				ownership: "user",
				skillKind: "skill_variant",
				displayName: "Interview coach",
				baseSkillId: "system:interview",
				baseSkillDisplayName: "Interview Pack",
			},
			draftVersion: 1,
		});

		expect(getByText("Interview coach")).toBeInTheDocument();
		const chipRow = getByRole("list", { name: "Attached to this message" });
		expect(within(chipRow).getByTestId("composer-chip-skill")).toBeDefined();
		expect(chipRow).toHaveTextContent("Interview coach");
		expect(
			getByRole("button", { name: "Remove pending skill Interview coach" }),
		).toBeInTheDocument();
		expect(queryByRole("listbox", { name: "Composer commands" })).toBeNull();
	});

	it("ignores linked source and pending skill drafts when the registry flag is disabled", async () => {
		const sendSpy = vi.fn();
		const draftSpy = vi.fn();
		const { getByPlaceholderText, getByRole, queryByText } = render(
			MessageInput,
			{
				composerCommandRegistryEnabled: false,
				draftLinkedSources: [
					{
						displayArtifactId: "display-disabled",
						promptArtifactId: "prompt-disabled",
						familyArtifactIds: ["display-disabled", "prompt-disabled"],
						name: "Disabled source.pdf",
						type: "document",
					},
				],
				draftPendingSkill: {
					id: "skill-disabled",
					ownership: "user",
					displayName: "Disabled Skill",
				},
				draftVersion: 1,
				onDraftChange: draftSpy,
				onSend: sendSpy,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		expect(queryByText("Disabled source.pdf")).toBeNull();
		expect(queryByText("Disabled Skill")).toBeNull();
		await waitFor(() =>
			expect(draftSpy).toHaveBeenCalledWith(
				expect.objectContaining({
					selectedLinkedSources: [],
					pendingSkill: null,
				}),
			),
		);

		await fireEvent.input(input, {
			target: { value: "Send without disabled draft state" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Send without disabled draft state",
				linkedSources: [],
				pendingSkill: null,
			}),
		);
	});

	it("clears pending composer state and restores it from the Undo toast", async () => {
		const draftSpy = vi.fn();
		const {
			queryByTitle,
			getByTitle,
			getByPlaceholderText,
			getByText,
			getByRole,
			findByTitle,
			queryByText,
		} = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			draftText: "Keep this draft",
			draftAttachments: [
				{
					artifact: {
						id: "artifact-draft-clear",
						type: "source_document",
						retrievalClass: "durable",
						name: "clear-attachment.pdf",
						mimeType: "application/pdf",
						sizeBytes: 7,
						conversationId: "conv-1",
						summary: null,
						createdAt: Date.now(),
						updatedAt: Date.now(),
					},
					promptReady: true,
					promptArtifactId: "normalized-clear-attachment",
					readinessError: null,
				},
			],
			draftLinkedSources: [
				{
					displayArtifactId: "display-clear",
					promptArtifactId: "prompt-clear",
					familyArtifactIds: ["display-clear", "prompt-clear"],
					name: "Clear source.md",
					type: "document",
				},
			],
			draftPendingSkill: {
				id: "skill-clear",
				ownership: "user",
				displayName: "Clear Skill",
			},
			draftVersion: 1,
			onDraftChange: draftSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		expect(await findByTitle("clear-attachment.pdf")).toBeInTheDocument();
		await fireEvent.input(input, {
			target: { value: "/clear Keep this draft" },
		});
		input.setSelectionRange("/clear".length, "/clear".length);
		await fireEvent.select(input);
		await fireEvent.click(getByRole("option", { name: /\/clear/i }));

		expect(input.value).toBe("");
		expect(queryByTitle("clear-attachment.pdf")).toBeNull();
		expect(queryByText("Clear source.md")).toBeNull();
		expect(queryByText("Clear Skill")).toBeNull();
		expect(draftSpy).toHaveBeenLastCalledWith(
			expect.objectContaining({
				draftText: "",
				selectedAttachmentIds: [],
				selectedLinkedSources: [],
				pendingSkill: null,
			}),
		);

		const toast = get(toasts).find(
			(entry) => entry.message === "Draft cleared",
		);
		expect(toast?.actionLabel).toBe("Undo");
		toast?.onAction?.();

		await waitFor(() => expect(input).toHaveValue(" Keep this draft"));
		expect(getByTitle("clear-attachment.pdf")).toBeInTheDocument();
		expect(getByText("Clear source.md")).toBeInTheDocument();
		expect(getByText("Clear Skill")).toBeInTheDocument();
	});

	it("keeps an out-of-order upload off a cleared draft and restores it with Undo", async () => {
		const onUploadFiles = vi.fn<(payload: UploadFilesPayload) => void>();
		const view = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			composerCommandRegistryEnabled: true,
			onUploadFiles,
		});
		const input = view.getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = view.container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const files = ["first.txt", "second.txt"].map(
			(name) => new File(["draft"], name, { type: "text/plain" }),
		);
		await fireEvent.change(fileInput, { target: { files } });
		const { done } = onUploadFiles.mock.calls[0][0];

		const result = (name: string): UploadDoneResult => ({
			success: true,
			attachment: {
				artifact: {
					id: name,
					name,
					type: "source_document",
					retrievalClass: "durable",
					mimeType: "text/plain",
					sizeBytes: 5,
					conversationId: "conv-1",
					summary: null,
					createdAt: 1,
					updatedAt: 1,
				},
				promptReady: true,
				promptArtifactId: name,
				readinessError: null,
			},
		});
		done(result("second.txt"), 1);
		await waitFor(() =>
			expect(view.getByTestId("composer-chip-attachment")).toHaveTextContent(
				"second.txt",
			),
		);

		await fireEvent.input(input, { target: { value: "Notes /clear" } });
		input.setSelectionRange(input.value.length, input.value.length);
		await fireEvent.select(input);
		await fireEvent.click(view.getByRole("option", { name: /\/clear/i }));
		expect(input.value).toBe("");
		done(result("first.txt"), 0);
		await tick();
		expect(view.queryByTitle("first.txt")).toBeNull();
		expect(view.queryByTitle("second.txt")).toBeNull();

		get(toasts)
			.find((toast) => toast.message === "Draft cleared")
			?.onAction?.();
		await waitFor(() =>
			expect(view.getAllByTestId("composer-chip-attachment")).toHaveLength(2),
		);
		expect(input.value).toBe("Notes ");
		expect(view.getByRole("button", { name: "Send message" })).toBeEnabled();
	});

	it("does not upload a file discarded while Home was reserving its conversation", async () => {
		let reserve = (_id: string) => {};
		const ensureConversation = vi.fn(
			() =>
				new Promise<string>((resolve) => {
					reserve = resolve;
				}),
		);
		const onUploadFiles = vi.fn();
		const view = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			attachmentsEnabled: true,
			ensureConversation,
			onUploadFiles,
		});
		const field = view.getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = view.container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["draft"], "private.txt", { type: "text/plain" })],
			},
		});
		expect(ensureConversation).toHaveBeenCalled();
		await fireEvent.input(field, { target: { value: "/clear" } });
		field.setSelectionRange(field.value.length, field.value.length);
		await fireEvent.select(field);
		await fireEvent.click(view.getByRole("option", { name: /\/clear/i }));
		const toast = get(toasts).find(
			(entry) => entry.message === "Draft cleared",
		);
		if (!toast) throw new Error("Clear should offer Undo for the pending file");
		dismissToast(toast.id);
		reserve("late-home-reservation");
		await tick();
		expect(onUploadFiles).not.toHaveBeenCalled();
		expect(view.queryByTitle("private.txt")).toBeNull();
	});

	it("disables the thinking toggle when the selected model does not support reasoning controls", async () => {
		selectedModel.set("provider:p1:no-thinking");
		fetchAvailableModelsMock.mockResolvedValueOnce({
			providers: [
				{
					id: "p1",
					name: "p1",
					displayName: "Provider 1",
					iconAssetId: null,
					iconUrl: null,
					processingRegionCode: null,
					privacyPolicyUrl: null,
					models: [
						{
							id: "provider:p1:no-thinking",
							displayName: "No Thinking Model",
							iconUrl: null,
							guideNoteEn: null,
							guideNoteHu: null,
							guideBadge: null,
							guideNoCost: false,
							estimatedTokensPerSecond: null,
							maxModelContext: null,
							inputUsdMicrosPer1m: 0,
							outputUsdMicrosPer1m: 0,
							supportsReasoningControls: false,
							supportsImages: false,
						},
					],
				},
			],
			modelAliases: {},
		});

		const { getByTestId } = render(MessageInput, {
			reasoningDepth: "thorough",
		});

		await openComposerMenu(getByTestId);
		await waitFor(() => {
			const thinking = getByTestId("thinking-toggle");
			expect(thinking).toHaveAttribute("aria-disabled", "true");
			expect(thinking).toHaveAttribute("aria-checked", "false");
			expect(thinking).toHaveAccessibleDescription(
				"This model does not support Thinking.",
			);
		});
	});

	it("sends the selected Reasoning depth with the next message", async () => {
		const sendSpy = vi.fn();
		const reasoningDepthChangeSpy = vi.fn();
		const { getByPlaceholderText, getByRole, getByTestId, rerender } = render(
			MessageInput,
			{
				onSend: sendSpy,
				reasoningDepth: "thorough",
				onReasoningDepthChange: reasoningDepthChangeSpy,
			},
		);

		await openComposerMenu(getByTestId);
		expect(getByTestId("thinking-toggle")).toHaveAttribute(
			"aria-checked",
			"true",
		);
		await fireEvent.click(getByTestId("thinking-toggle"));

		expect(reasoningDepthChangeSpy).toHaveBeenCalledWith("quick");

		await rerender({
			onSend: sendSpy,
			reasoningDepth: "quick",
			onReasoningDepthChange: reasoningDepthChangeSpy,
		});
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Answer directly" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Answer directly",
				reasoningDepth: "quick",
			}),
		);
	});

	it("clears stale conversation ids when the parent resets the prop to null", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByLabelText, rerender } = render(
			MessageInput,
			{
				conversationId: "conv-stale",
				onSend: sendSpy,
			},
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const button = getByLabelText("Send message") as HTMLButtonElement;

		await rerender({
			conversationId: null,
			onSend: sendSpy,
		});

		await fireEvent.input(input, { target: { value: "Fresh message" } });
		await fireEvent.click(button);

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Fresh message",
				conversationId: null,
			}),
		);
	});

	it("dispatches send event and clears input on Ctrl+Enter", async () => {
		const mockSend = vi.fn();
		const { getByPlaceholderText } = render(MessageInputWrapper, {
			onSend: mockSend,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "Hello World" } });
		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

		expect(mockSend).toHaveBeenCalledTimes(1);
		expect(mockSend).toHaveBeenCalledWith("Hello World");
		expect(input.value).toBe("");
	});

	it("does not send on plain Enter, but dispatches send from the current textarea value on Ctrl+Enter", async () => {
		const mockSend = vi.fn();
		const { getByPlaceholderText } = render(MessageInputWrapper, {
			onSend: mockSend,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		input.value = "Hello from plain Enter";
		const notPrevented = await fireEvent.keyDown(input, {
			key: "Enter",
			shiftKey: false,
		});

		// A plain Enter keydown must fall through to the textarea's own
		// newline-insertion default — so the (cancelable) event must NOT be
		// prevented, and send must not be called.
		expect(notPrevented).toBe(true);
		expect(mockSend).not.toHaveBeenCalled();
		expect(input.value).toBe("Hello from plain Enter");

		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

		expect(mockSend).toHaveBeenCalledTimes(1);
		expect(mockSend).toHaveBeenCalledWith("Hello from plain Enter");
		await waitFor(() => expect(input.value).toBe(""));
	});

	it("inserts newline but does not send on shift+enter", async () => {
		const mockSend = vi.fn();
		const { getByPlaceholderText } = render(MessageInputWrapper, {
			onSend: mockSend,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "Line 1\nLine 2" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: true });

		expect(mockSend).not.toHaveBeenCalled();
		expect(input.value).toBe("Line 1\nLine 2");
	});

	it("does not send if input is only whitespace", async () => {
		const mockSend = vi.fn();
		const { getByPlaceholderText, getByLabelText } = render(
			MessageInputWrapper,
			{ onSend: mockSend },
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const button = getByLabelText("Send message") as HTMLButtonElement;

		await fireEvent.input(input, { target: { value: "   \n  " } });

		expect(button.disabled).toBe(true);

		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
		expect(mockSend).not.toHaveBeenCalled();
	});

	it("blocks send when over the max length", async () => {
		const maxLength = 10;
		const mockSend = vi.fn();
		const { getByPlaceholderText, getByLabelText } = render(
			MessageInputWrapper,
			{ maxLength, onSend: mockSend },
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const button = getByLabelText("Send message") as HTMLButtonElement;

		await fireEvent.input(input, { target: { value: "123456789" } });
		expect(button.disabled).toBe(false);

		await fireEvent.input(input, { target: { value: "12345678901" } });
		expect(button.disabled).toBe(true);

		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
		expect(mockSend).not.toHaveBeenCalled();
	});

	it("disables send while an attachment upload is still in progress", async () => {
		const sendSpy = vi.fn();
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const { container, getByPlaceholderText, getByLabelText, getByText } =
			render(MessageInput, {
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onSend: sendSpy,
				onUploadFiles: uploadFilesHandler,
			});

		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const sendButton = getByLabelText("Send message") as HTMLButtonElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		await fireEvent.input(textarea, { target: { value: "Use this file" } });
		expect(sendButton.disabled).toBe(false);

		const file = new File(["hello"], "recipe.txt", { type: "text/plain" });
		await fireEvent.change(fileInput, { target: { files: [file] } });

		await waitFor(() => {
			expect(getByText("Uploading file...")).toBeDefined();
			expect(sendButton.disabled).toBe(true);
		});

		// Simulate page completing the upload
		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-1",
					type: "source_document",
					retrievalClass: "durable",
					name: "recipe.txt",
					mimeType: "text/plain",
					sizeBytes: 12,
					conversationId: "conv-1",
					summary: "Dinner recipe",
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "normalized-1",
				readinessError: null,
			},
		});

		await waitFor(() => {
			expect(sendButton.disabled).toBe(false);
		});
		expect(sendSpy).not.toHaveBeenCalled();
	});

	it("queues send intent on Ctrl+Enter while attachment processing is running and auto-sends when ready", async () => {
		const sendSpy = vi.fn();
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const { container, getByPlaceholderText, getByText } = render(
			MessageInput,
			{
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onSend: sendSpy,
				onUploadFiles: uploadFilesHandler,
			},
		);

		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		await fireEvent.input(textarea, { target: { value: "Send when ready" } });
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "notes.pdf", { type: "application/pdf" })],
			},
		});

		await waitFor(() => {
			expect(getByText("Uploading file...")).toBeDefined();
		});

		await fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });

		await waitFor(() => {
			expect(
				getByText(
					"Message will send automatically when file processing finishes.",
				),
			).toBeDefined();
		});

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-auto-send-1",
					type: "source_document",
					retrievalClass: "durable",
					name: "notes.pdf",
					mimeType: "application/pdf",
					sizeBytes: 12,
					conversationId: "conv-1",
					summary: "OCR me",
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "normalized-auto-send-1",
				readinessError: null,
			},
		});

		await waitFor(() => {
			expect(sendSpy).toHaveBeenCalledTimes(1);
		});
		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({ message: "Send when ready" }),
		);
	});

	// A queue made while the bytes were still moving must not outlive the
	// upload. A failed request leaves no chip behind at all, so the auto-send
	// would otherwise fire the moment the upload state went idle.
	it("drops a queued send when the upload request itself fails", async () => {
		const sendSpy = vi.fn();
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const {
			container,
			getByPlaceholderText,
			getByTestId,
			getByText,
			queryByText,
		} = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onSend: sendSpy,
			onUploadFiles: (payload: UploadFilesPayload) => {
				doneCallback = payload.done;
			},
		});
		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		await fireEvent.input(textarea, {
			target: { value: "Send with the file" },
		});
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});
		await waitFor(() =>
			expect(getByTestId("composer-chip-upload")).toBeInTheDocument(),
		);
		await fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
		await waitFor(() =>
			expect(
				getByText(
					"Message will send automatically when file processing finishes.",
				),
			).toBeDefined(),
		);

		completeUpload(doneCallback, {
			success: false,
			fileName: "scan.pdf",
			error: "Upload failed",
		});

		await waitFor(() =>
			expect(getByTestId("attachment-error")).toHaveTextContent(
				"scan.pdf: Upload failed",
			),
		);
		expect(
			queryByText(
				"Message will send automatically when file processing finishes.",
			),
		).toBeNull();
		await tick();
		expect(sendSpy).not.toHaveBeenCalled();
	});

	it("blocks send when an uploaded attachment is not prompt-ready", async () => {
		const sendSpy = vi.fn();
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const {
			container,
			getByPlaceholderText,
			getByLabelText,
			getByTestId,
			queryByText,
			queryByTestId,
		} = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onSend: sendSpy,
			onUploadFiles: uploadFilesHandler,
		});

		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const sendButton = getByLabelText("Send message") as HTMLButtonElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		await fireEvent.input(textarea, { target: { value: "Use this file" } });
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-2",
					type: "source_document",
					retrievalClass: "durable",
					name: "scan.pdf",
					mimeType: "application/pdf",
					sizeBytes: 128,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: false,
				promptArtifactId: null,
				readinessError: "This file could not be prepared for chat.",
			},
		});

		// The chip is the surface now: a short localized clause, an X, and the
		// server's own sentence in the details popover — never a red line under
		// the composer.
		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		expect(chip).toHaveTextContent("Could not be prepared");
		expect(chip.querySelector(".composer-chip__remove")).not.toBeNull();
		expect(
			queryByText(/scan\.pdf: This file could not be prepared for chat\./),
		).toBeNull();
		expect(queryByTestId("attachment-error")).toBeNull();
		expect(sendButton.disabled).toBe(true);

		await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
		expect(
			await waitFor(() => getByTestId("composer-chip-failure-details")),
		).toHaveTextContent("This file could not be prepared for chat.");

		await fireEvent.click(sendButton);
		expect(sendSpy).not.toHaveBeenCalled();
	});

	// The server's readiness sentence is English whatever the user's language
	// is. It now travels with a code beside it, and THAT is what the chip and
	// its details popover render — otherwise a Hungarian user reads Hungarian
	// chips above an English refusal.
	it("renders the readiness refusal in the user's language, from its code", async () => {
		uiLanguage.set("hu");
		try {
			let doneCallback: ((result: UploadDoneResult) => void) | null = null;
			const { container, getByTestId, queryByText } = render(MessageInput, {
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onUploadFiles: (payload: UploadFilesPayload) => {
					doneCallback = payload.done;
				},
			});
			const fileInput = container.querySelector(
				'input[type="file"]',
			) as HTMLInputElement;
			await fireEvent.change(fileInput, {
				target: {
					files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
				},
			});

			completeUpload(doneCallback, {
				success: true,
				attachment: {
					artifact: {
						id: "artifact-hu",
						type: "source_document",
						retrievalClass: "durable",
						name: "scan.pdf",
						mimeType: "application/pdf",
						sizeBytes: 128,
						conversationId: "conv-1",
						summary: null,
						createdAt: Date.now(),
						updatedAt: Date.now(),
					},
					promptReady: false,
					promptArtifactId: null,
					readinessError:
						"This file could not be prepared for chat. Supported extraction currently works best for text.",
					readinessErrorCode: "not_prepared",
				},
			});

			const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
			expect(chip).toHaveTextContent("Nincs előkészítve");
			await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
			const details = await waitFor(() =>
				getByTestId("composer-chip-failure-details"),
			);
			expect(details).toHaveTextContent(
				/Ezt a fájlt nem sikerült előkészíteni a beszélgetéshez/i,
			);
			expect(details.textContent).not.toContain("could not be prepared");
			// The old red per-attachment line is gone.
			expect(queryByText(/scan\.pdf: /)).toBeNull();
		} finally {
			uiLanguage.set("en");
		}
	});

	// A server that predates the codes still has to say something specific.
	it("falls back to the server sentence when no code came with it", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const { container, getByTestId, queryByText } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: (payload: UploadFilesPayload) => {
				doneCallback = payload.done;
			},
		});
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["old"], "legacy.pdf", { type: "application/pdf" })],
			},
		});

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-legacy",
					type: "source_document",
					retrievalClass: "durable",
					name: "legacy.pdf",
					mimeType: "application/pdf",
					sizeBytes: 128,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: false,
				promptArtifactId: null,
				readinessError: "Something specific the old server said.",
			},
		});

		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		expect(chip).toHaveTextContent("Could not be prepared");
		expect(
			queryByText(/legacy\.pdf: Something specific the old server said\./),
		).toBeNull();
		await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
		expect(
			await waitFor(() => getByTestId("composer-chip-failure-details")),
		).toHaveTextContent("Something specific the old server said.");
	});

	// The stale readiness row is what used to paint a red "This file is still
	// being prepared" under a succeeded job. The ledger is the authority: once
	// the job is terminal, the composer stops repeating the upload response's
	// earlier verdict.
	it("never repeats a stale 'still being prepared' verdict after the job succeeded", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const {
			container,
			getByPlaceholderText,
			getByLabelText,
			getByTestId,
			queryByText,
			queryByTestId,
		} = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: (payload: UploadFilesPayload) => {
				doneCallback = payload.done;
			},
		});
		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.input(textarea, { target: { value: "Use this file" } });
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-stale",
					type: "source_document",
					retrievalClass: "durable",
					name: "scan.pdf",
					mimeType: "application/pdf",
					sizeBytes: 128,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: false,
				promptArtifactId: null,
				readinessError:
					"This file is still being prepared for chat. Wait a moment and send it again.",
				readinessErrorCode: "still_preparing",
				extraction: {
					id: "job-stale",
					sourceArtifactId: "artifact-stale",
					normalizedArtifactId: "normalized-stale",
					status: "succeeded",
					intakeRoute: "mineru",
					fileName: "scan.pdf",
					attemptCount: 1,
					maxAttempts: 3,
					retryable: false,
					cancelable: false,
					error: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
					startedAt: Date.now(),
					legacy: false,
				},
			},
		});

		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		expect(chip.querySelector(".composer-chip__remove")).not.toBeNull();
		expect(chip).not.toHaveAttribute("aria-busy", "true");
		expect(queryByText(/still being prepared for chat/i)).toBeNull();
		expect(queryByText(/scan\.pdf: /)).toBeNull();
		expect(getByLabelText("Send message")).not.toBeDisabled();

		// No failure, so there is nothing for a details popover to say.
		await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
		expect(queryByTestId("composer-chip-failure-details")).toBeNull();
	});

	it("puts a terminal no-job readiness failure on the chip and lets the X remove it", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const { container, getByTestId, queryByTestId } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: (payload: UploadFilesPayload) => {
				doneCallback = payload.done;
			},
		});
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-nojob",
					type: "source_document",
					retrievalClass: "durable",
					name: "scan.pdf",
					mimeType: "application/pdf",
					sizeBytes: 128,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: false,
				promptArtifactId: null,
				readinessError:
					"This file was uploaded, but no usable readable text could be prepared for chat from it.",
				readinessErrorCode: "no_usable_text",
			},
		});

		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		expect(chip).toHaveTextContent("No usable text");
		expect(chip).not.toHaveAttribute("aria-busy", "true");
		const remove = chip.querySelector(
			".composer-chip__remove",
		) as HTMLElement | null;
		expect(remove).not.toBeNull();

		await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
		const popover = await waitFor(() =>
			getByTestId("composer-chip-failure-details"),
		);
		expect(popover).toHaveTextContent(
			"This file was uploaded, but no usable readable text could be prepared for chat from it.",
		);
		// The × is the chip's only focus stop, so the open popover is what its
		// accessible description points at — not a wrapper nobody can focus.
		expect(remove?.getAttribute("aria-describedby")).toBe(popover.id);

		// Focusing the chip opens the same detail (it is not a hover-only fact).
		await fireEvent.mouseLeave(getByTestId("composer-chip-failure-anchor"));
		await waitFor(() =>
			expect(queryByTestId("composer-chip-failure-details")).toBeNull(),
		);
		await fireEvent.focusIn(getByTestId("composer-chip-failure-anchor"));
		expect(
			await waitFor(() => getByTestId("composer-chip-failure-details")),
		).toHaveTextContent(
			"This file was uploaded, but no usable readable text could be prepared for chat from it.",
		);

		await fireEvent.click(remove as HTMLElement);
		expect(queryByTestId("composer-chip-attachment")).toBeNull();
		expect(queryByTestId("composer-chip-failure-details")).toBeNull();
	});

	// A terminal ledger SUCCESS is not a usable attachment: extraction can
	// succeed at producing a normalized document whose text is still unusable.
	// The readiness verdict is the authority there, and Send must stay closed.
	it("treats a succeeded job with an unusable result as a terminal failure", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const { container, getByPlaceholderText, getByLabelText, getByTestId } =
			render(MessageInput, {
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onUploadFiles: (payload: UploadFilesPayload) => {
					doneCallback = payload.done;
				},
			});
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Use this file" },
		});
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-succeeded-unusable",
					type: "source_document",
					retrievalClass: "durable",
					name: "scan.pdf",
					mimeType: "application/pdf",
					sizeBytes: 128,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: false,
				promptArtifactId: null,
				readinessError:
					"This file was uploaded, but no usable readable text could be prepared for chat from it.",
				readinessErrorCode: "no_usable_text",
				extraction: {
					id: "job-succeeded-unusable",
					sourceArtifactId: "artifact-succeeded-unusable",
					normalizedArtifactId: "normalized-unusable",
					status: "succeeded",
					intakeRoute: "mineru",
					fileName: "scan.pdf",
					attemptCount: 1,
					maxAttempts: 3,
					retryable: false,
					cancelable: false,
					error: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
					startedAt: Date.now(),
					legacy: false,
				},
			},
		});

		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		expect(chip).toHaveTextContent("No usable text");
		expect(chip).not.toHaveAttribute("aria-busy", "true");
		expect(chip.querySelector(".composer-chip__remove")).not.toBeNull();
		expect(getByLabelText("Send message")).toBeDisabled();
	});

	it("emits onUploadFiles with all selected files from one picker action", async () => {
		const uploadFilesSpy = vi.fn();
		const { container, findByTitle } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesSpy,
		});

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const firstFile = new File(["first"], "first.txt", { type: "text/plain" });
		const secondFile = new File(["second"], "second.txt", {
			type: "text/plain",
		});

		await fireEvent.change(fileInput, {
			target: { files: [firstFile, secondFile] },
		});

		expect(uploadFilesSpy).toHaveBeenCalledTimes(1);
		const payload = uploadFilesSpy.mock.calls[0][0];
		expect(payload.files).toHaveLength(2);
		expect(payload.files[0].name).toBe("first.txt");
		expect(payload.files[1].name).toBe("second.txt");

		// Simulate both uploads completing via done callback
		payload.done({
			success: true,
			attachment: {
				artifact: {
					id: "artifact-multi-1",
					type: "source_document",
					retrievalClass: "durable",
					name: "first.txt",
					mimeType: "text/plain",
					sizeBytes: 5,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "normalized-multi-1",
				readinessError: null,
			},
		});
		payload.done({
			success: true,
			attachment: {
				artifact: {
					id: "artifact-multi-2",
					type: "source_document",
					retrievalClass: "durable",
					name: "second.txt",
					mimeType: "text/plain",
					sizeBytes: 6,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "normalized-multi-2",
				readinessError: null,
			},
		});

		expect(await findByTitle("first.txt")).toBeDefined();
		expect(await findByTitle("second.txt")).toBeDefined();
	});

	it("ignores stale async draft emissions after send clears the composer", async () => {
		let resolveConversation: ((id: string) => void) | null = null;
		const ensureConversation = vi.fn(
			() =>
				new Promise<string>((resolve) => {
					resolveConversation = resolve;
				}),
		);
		const sendSpy = vi.fn();
		const draftSpy = vi.fn();
		const { getByPlaceholderText } = render(MessageInputWrapper, {
			ensureConversation,
			onSend: (message: string) =>
				sendSpy({
					message,
					attachmentIds: [],
					attachments: [],
					conversationId: null,
				}),
			onDraftChange: draftSpy,
		});

		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(input, { target: { value: "Race me" } });
		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

		expect(sendSpy).toHaveBeenCalledWith({
			message: "Race me",
			attachmentIds: [],
			attachments: [],
			conversationId: null,
		});
		expect(draftSpy).toHaveBeenCalledTimes(1);
		expect(draftSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				conversationId: null,
				draftText: "",
				selectedAttachmentIds: [],
			}),
		);

		const resolveDraftConversation = resolveConversation as unknown as
			| ((id: string) => void)
			| null;
		if (!resolveDraftConversation) {
			throw new Error("Draft conversation resolver was not registered.");
		}
		resolveDraftConversation("conv-race");
		await waitFor(() => {
			expect(ensureConversation).toHaveBeenCalledTimes(1);
		});
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(draftSpy).toHaveBeenCalledTimes(1);
	});

	it("does not create a draft conversation for raw command triggers", async () => {
		const ensureConversation = vi.fn(async () => "conv-command");
		const draftSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			ensureConversation,
			onDraftChange: draftSpy,
		});
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "/" } });
		await waitFor(() =>
			expect(
				getByRole("listbox", { name: "Composer commands" }),
			).toBeInTheDocument(),
		);
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(ensureConversation).not.toHaveBeenCalled();

		await fireEvent.input(input, { target: { value: "$" } });
		await waitFor(() =>
			expect(
				getByRole("listbox", { name: "Composer commands" }),
			).toBeInTheDocument(),
		);
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(ensureConversation).not.toHaveBeenCalled();
	});

	it("queues the next message on Ctrl+Enter while generation is in progress", async () => {
		const queueSpy = vi.fn();
		const { getByPlaceholderText, queryByTestId } = render(
			MessageInputWrapper,
			{
				isGenerating: true,
				onQueue: queueSpy,
			},
		);

		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(input, { target: { value: "Queue this next" } });
		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

		expect(queueSpy).toHaveBeenCalledTimes(1);
		expect(queueSpy).toHaveBeenCalledWith("Queue this next");
		expect(input.value).toBe("");
		expect(queryByTestId("queue-button")).toBeNull();
	});

	it("keeps queue available but hides Stop when the active turn cannot be stopped", async () => {
		const queueSpy = vi.fn();
		const stopSpy = vi.fn();
		const { getByPlaceholderText, getByTestId, queryByRole } = render(
			MessageInput,
			{
				isGenerating: true,
				canStopStreaming: false,
				onQueue: queueSpy,
				onStop: stopSpy,
			},
		);

		expect(queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();

		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(input, { target: { value: "Queue this next" } });
		await fireEvent.click(getByTestId("queue-button"));

		expect(queueSpy).toHaveBeenCalledWith(
			expect.objectContaining({ message: "Queue this next" }),
		);
		expect(stopSpy).not.toHaveBeenCalled();
	});

	it("does not clear the draft when the queue slot is already occupied", async () => {
		const queueSpy = vi.fn();
		const { getByPlaceholderText } = render(MessageInputWrapper, {
			isGenerating: true,
			hasQueuedMessage: true,
			queuedMessagePreview: "Already queued",
			onQueue: queueSpy,
		});

		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(input, { target: { value: "Keep this draft" } });
		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

		expect(queueSpy).not.toHaveBeenCalled();
		expect(input.value).toBe("Keep this draft");
	});

	it("allows deleting the queued message from the banner", async () => {
		const deleteSpy = vi.fn();
		const { getByTestId } = render(MessageInputWrapper, {
			hasQueuedMessage: true,
			queuedMessagePreview: "Already queued",
			onDeleteQueuedMessage: deleteSpy,
		});

		await fireEvent.click(getByTestId("delete-queued-button"));

		expect(deleteSpy).toHaveBeenCalledTimes(1);
	});

	it("emits onUploadFiles when files are picked via file picker", async () => {
		const uploadFilesSpy = vi.fn();
		const { container } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesSpy,
		});

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const file = new File(["hello"], "test.txt", { type: "text/plain" });

		await fireEvent.change(fileInput, { target: { files: [file] } });

		expect(uploadFilesSpy).toHaveBeenCalledTimes(1);
		expect(uploadFilesSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				files: [file],
				conversationId: "conv-1",
			}),
		);
		expect(uploadFilesSpy.mock.calls[0][0].done).toBeInstanceOf(Function);
	});

	it("uses the registered upload handler to show progress for dropped files", async () => {
		let registeredUpload: ((files: FileList | null) => Promise<void>) | null =
			null;
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const { findByTitle, findByText, queryByText } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadReady: (uploadFn: (files: FileList | null) => Promise<void>) => {
				registeredUpload = uploadFn;
			},
			onUploadFiles: uploadFilesHandler,
		});

		await waitFor(() => {
			expect(registeredUpload).toBeInstanceOf(Function);
		});
		const file = new File(["# dropped"], "dropped.md", {
			type: "text/markdown",
		});
		await getRegisteredUpload(registeredUpload)([file] as unknown as FileList);

		expect(uploadFilesHandler).toHaveBeenCalledTimes(1);
		expect(uploadFilesHandler).toHaveBeenCalledWith(
			expect.objectContaining({
				files: [file],
				conversationId: "conv-1",
			}),
		);
		expect(await findByText("Uploading file...")).toBeDefined();

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-dropped",
					type: "source_document",
					retrievalClass: "durable",
					name: "dropped.md",
					mimeType: "text/markdown",
					sizeBytes: 9,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "artifact-dropped",
				readinessError: null,
			},
		});

		await waitFor(() => {
			expect(queryByText("Uploading file...")).toBeNull();
		});
		expect(await findByTitle("dropped.md")).toBeDefined();
	});

	it("adds attachment to list when done callback is called with success", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const { container, findByTitle } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesHandler,
		});

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const file = new File(["content"], "report.pdf", {
			type: "application/pdf",
		});

		await fireEvent.change(fileInput, { target: { files: [file] } });

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-1",
					type: "source_document",
					retrievalClass: "durable",
					name: "report.pdf",
					mimeType: "application/pdf",
					sizeBytes: 7,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "normalized-1",
				readinessError: null,
			},
		});

		expect(await findByTitle("report.pdf")).toBeDefined();
	});

	it("does not reselect already attached conversation artifacts in the composer", async () => {
		const { queryByTitle } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
		});

		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(queryByTitle("already-sent.pdf")).toBeNull();
	});

	it("still restores explicitly saved draft attachments", async () => {
		const { findByTitle } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			draftVersion: 1,
			draftAttachments: [
				{
					artifact: {
						id: "artifact-draft",
						type: "source_document",
						retrievalClass: "durable",
						name: "draft-attachment.pdf",
						mimeType: "application/pdf",
						sizeBytes: 7,
						conversationId: "conv-1",
						summary: null,
						createdAt: Date.now(),
						updatedAt: Date.now(),
					},
					promptReady: true,
					promptArtifactId: "normalized-draft",
					readinessError: null,
				},
			],
		});

		expect(await findByTitle("draft-attachment.pdf")).toBeDefined();
	});

	it("shows error when done callback is called with failure", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const { container, findByText } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesHandler,
		});

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const file = new File(["broken"], "corrupt.pdf", {
			type: "application/pdf",
		});

		await fireEvent.change(fileInput, { target: { files: [file] } });

		completeUpload(doneCallback, {
			success: false,
			fileName: "corrupt.pdf",
			error: "Server rejected the file",
		});

		expect(
			await findByText("corrupt.pdf: Server rejected the file"),
		).toBeDefined();
	});

	it("rejects oversized file locally without emitting onUploadFiles", async () => {
		const uploadFilesSpy = vi.fn();
		const { container, findByText } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesSpy,
		});

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const largeFile = new File(["x"], "huge.pdf", { type: "application/pdf" });
		Object.defineProperty(largeFile, "size", { value: 101 * 1024 * 1024 });

		await fireEvent.change(fileInput, { target: { files: [largeFile] } });

		expect(uploadFilesSpy).not.toHaveBeenCalled();
		expect(await findByText(/exceed.*100MB|exceed.*upload size/)).toBeDefined();
	});

	// The composer's limit is no longer a literal 100 MB: it is whatever the
	// server last reported, seeded by the SSR shell and refreshed by every
	// upload intent.
	it("takes the size limit from the store, not a hardcoded 100MB", async () => {
		setMaxFileUploadSize(10 * 1024 * 1024);
		const uploadFilesSpy = vi.fn();
		const { container, findByText } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesSpy,
		});

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		// Comfortably under the old 100 MB literal, over the reported limit.
		const file = new File(["x"], "mid.pdf", { type: "application/pdf" });
		Object.defineProperty(file, "size", { value: 20 * 1024 * 1024 });

		await fireEvent.change(fileInput, { target: { files: [file] } });

		expect(uploadFilesSpy).not.toHaveBeenCalled();
		expect(await findByText(/10MB/)).toBeDefined();
	});

	it("publishes the chat accept list on its file input", async () => {
		// Before this, the composer's input had no `accept` at all, so the OS
		// picker offered every file on disk and the server refused it later.
		const { container } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
		});

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		const accept = fileInput.getAttribute("accept") ?? "";

		expect(accept).toBe(getAcceptAttribute("chat"));
		expect(accept.split(",")).toContain(".pdf");
		expect(accept.split(",")).toContain(".py");
		// Rejected intake routes are offered nowhere.
		expect(accept.split(",")).not.toContain(".mp4");
		expect(accept.split(",")).not.toContain(".zip");
	});

	it("keeps Send closed without the old gray extracting hint while a file is being read", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const { container, getByPlaceholderText, getByTestId, queryByTestId } =
			render(MessageInput, {
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onUploadFiles: uploadFilesHandler,
			});

		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		await fireEvent.input(input, { target: { value: "Use this file" } });
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});

		// Upload is in flight → "Uploading file..." hint renders beside the send button.
		await waitFor(() => {
			expect(getByTestId("send-disabled-hint")).toHaveTextContent(
				"Uploading file...",
			);
		});

		// Simulate the file landing but still not prompt-ready (extracting).
		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-unready",
					type: "source_document",
					retrievalClass: "durable",
					name: "scan.pdf",
					mimeType: "application/pdf",
					sizeBytes: 128,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
			},
		});

		// The old "Extracting document text… ~10s" line is gone. The chip's
		// spinner says the same thing without a promise about how long it takes.
		await waitFor(() => {
			expect(queryByTestId("send-disabled-hint")).toBeNull();
		});
		expect(getByTestId("composer-chip-busy")).toBeInTheDocument();
		expect(getByTestId("composer-chip-attachment")).toHaveAttribute(
			"aria-busy",
			"true",
		);
	});

	it("hides the disabled-send hint when the message is over-length", async () => {
		const uploadFilesHandler = vi.fn((_payload: UploadFilesPayload) => {});

		const { container, getByPlaceholderText, queryByTestId } = render(
			MessageInput,
			{
				conversationId: "conv-1",
				attachmentsEnabled: true,
				maxLength: 10,
				onUploadFiles: uploadFilesHandler,
			},
		);

		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		await fireEvent.input(input, { target: { value: "Over limit!" } });
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});

		// Upload is in flight, but the over-length red counter takes priority
		// and no disabled-send hint is shown.
		await waitFor(() => {
			expect(queryByTestId("send-disabled-hint")).toBeNull();
		});
	});

	it("shows an always-visible over-length counter once the message exceeds maxLength (ADR-0043 14f)", async () => {
		const mockSend = vi.fn();
		const { getByPlaceholderText, getByTestId, getByLabelText } = render(
			MessageInputWrapper,
			{ maxLength: 10000, onSend: mockSend },
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const button = getByLabelText("Send message") as HTMLButtonElement;

		await fireEvent.input(input, { target: { value: "a".repeat(12043) } });

		expect(getByTestId("over-length-counter")).toHaveTextContent(
			"12,043 / 10,000 — too long to send",
		);
		expect(button.disabled).toBe(true);
	});

	it("hides the over-length counter when the message is within maxLength", async () => {
		const { getByPlaceholderText, queryByTestId } = render(
			MessageInputWrapper,
			{ maxLength: 10000 },
		);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "Well within range" } });

		expect(queryByTestId("over-length-counter")).toBeNull();
	});

	it("hides the disabled-send hint when send is enabled", async () => {
		const { getByPlaceholderText, queryByTestId } = render(MessageInput);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;

		await fireEvent.input(input, { target: { value: "Hello" } });
		expect(queryByTestId("send-disabled-hint")).toBeNull();
	});

	it("focuses the composer when / is pressed outside a text field", async () => {
		localStorage.removeItem("alfyai:composer:slashHintDismissed");
		const { getByPlaceholderText } = render(MessageInput);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		input.blur();

		await fireEvent.keyDown(document.body, { key: "/" });

		expect(document.activeElement).toBe(input);
	});

	it("does not steal focus when / is typed inside a text field", async () => {
		const { getByPlaceholderText } = render(MessageInput);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const other = document.createElement("input");
		other.type = "text";
		document.body.appendChild(other);
		other.focus();

		await fireEvent.keyDown(other, { key: "/" });

		expect(document.activeElement).toBe(other);
		expect(input).not.toBe(document.activeElement);
		other.remove();
	});

	it("does not trigger the / shortcut with modifier keys", async () => {
		const { getByPlaceholderText } = render(MessageInput);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		input.blur();

		await fireEvent.keyDown(document.body, { key: "/", ctrlKey: true });
		expect(document.activeElement).not.toBe(input);

		await fireEvent.keyDown(document.body, { key: "/", metaKey: true });
		expect(document.activeElement).not.toBe(input);
	});

	it("dismisses the slash-shortcut coach hint after the first focus", async () => {
		localStorage.removeItem("alfyai:composer:slashHintDismissed");
		const { getByPlaceholderText, queryByTestId } = render(MessageInput);
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		input.blur();
		await tick();

		// Hint is visible before the composer is focused.
		expect(queryByTestId("slash-shortcut-hint")).not.toBeNull();

		// Pressing / focuses the composer, which dismisses the hint.
		await fireEvent.keyDown(document.body, { key: "/" });
		await tick();

		expect(queryByTestId("slash-shortcut-hint")).toBeNull();
	});
});

// Incognito, one-way (docs/plans/incognito-one-way-spec.md). There is no
// switch anywhere in the composer any more — not on the bar, not in the "+"
// menu, not in the face's own card. The flag can only ever be armed, and only
// from the landing page's mask button (page.svelte / Header.svelte own
// tests) before a conversation exists; once a conversation has it, it stays.
describe("MessageInput incognito menu row", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
	});

	it("draws no incognito row in the '+' menu, incognito on or off", async () => {
		for (const memoryIncognito of [true, false]) {
			const { getByTestId, queryByTestId, unmount } = render(MessageInput, {
				props: { conversationId: "conv-1", memoryIncognito },
			});
			await openComposerMenu(getByTestId);
			expect(queryByTestId("incognito-toggle")).toBeNull();
			unmount();
		}
	});
});

// ── Incognito redesign (one-way): the mask face, the placeholder and the
// card ──
//
// The old full-width accent notice above the composer is gone, and so is the
// switch the card used to carry. While the flag is on, the action row grows
// a fifth face (a dashed mask in ink), the empty textarea says what the mask
// means, and the face opens a small card that says what incognito means for
// this chat and offers a "New chat" pill — not a way back to normal, which
// does not exist.
describe("MessageInput incognito indicator", () => {
	let animateSpy: { mockRestore: () => void } | null = null;

	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		uiLanguage.set("en");
		selectedModel.set("model1");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		// The card plays an outro; jsdom has no Web Animations, so the block
		// that holds it would otherwise linger. Finish every animation at once
		// so "the face is gone" can be asserted on the DOM.
		if (!("animate" in Element.prototype)) {
			Object.defineProperty(Element.prototype, "animate", {
				configurable: true,
				writable: true,
				value: () => ({}),
			});
		}
		animateSpy = vi
			.spyOn(Element.prototype, "animate")
			.mockImplementation(() => {
				const animation = {
					finished: Promise.resolve(),
					cancel: vi.fn(),
					play: vi.fn(),
					onfinish: null as Animation["onfinish"],
				} as unknown as Animation;
				setTimeout(() => {
					animation.onfinish?.call(
						animation,
						new Event("finish") as AnimationPlaybackEvent,
					);
				}, 0);
				return animation;
			});
	});

	afterEach(() => {
		animateSpy?.mockRestore();
		animateSpy = null;
	});

	function renderIncognito(memoryIncognito = true) {
		return render(MessageInput, {
			props: { conversationId: "conv-1", memoryIncognito },
		});
	}

	it("draws nothing extra while incognito is off", () => {
		const { queryByTestId, getByPlaceholderText, queryByText } =
			renderIncognito(false);

		expect(queryByTestId("incognito-face")).toBeNull();
		expect(queryByTestId("incognito-popover")).toBeNull();
		expect(queryByText(/won't be saved to memory/i)).toBeNull();
		expect(getByPlaceholderText("Type a message...")).toBeInTheDocument();
	});

	it("shows the mask as a fifth face, dashed like the composer's own hairline, with the incognito placeholder", () => {
		const { getByTestId, getByPlaceholderText, queryByText, queryByRole } =
			renderIncognito();

		const face = getByTestId("incognito-face");
		expect(face).toHaveAttribute("aria-pressed", "true");
		expect(face).toHaveAttribute("aria-label", "Incognito is on");
		expect(face).toHaveAttribute("aria-expanded", "false");
		// Incognito appears after the standard toolbar chips.
		const bar = face.closest("[data-testid=composer-toolbar]");
		expect(bar).not.toBeNull();
		const faces = Array.from((bar as HTMLElement).querySelectorAll(".chip"));
		expect(faces.at(-1)).toBe(face);
		expect(faces.map((el) => el.getAttribute("data-testid"))).toEqual([
			"composer-tools-trigger",
			"attach-toggle",
			"model-chip",
			"connections-toggle",
			"incognito-face",
		]);

		expect(
			getByPlaceholderText("Incognito · nothing here is remembered"),
		).toBeInTheDocument();
		// The notice row is gone for good.
		expect(queryByText(/won't be saved to memory/i)).toBeNull();
		expect(queryByRole("status", { name: /incognito/i })).toBeNull();
	});

	it("uses the short placeholder on a phone", () => {
		const original = Object.getOwnPropertyDescriptor(window, "innerWidth");
		Object.defineProperty(window, "innerWidth", {
			configurable: true,
			value: 390,
		});
		try {
			const { getByPlaceholderText } = renderIncognito();
			expect(
				getByPlaceholderText("Incognito · not remembered"),
			).toBeInTheDocument();
		} finally {
			if (original) Object.defineProperty(window, "innerWidth", original);
		}
	});

	it("keeps the placeholder in Hungarian too", () => {
		uiLanguage.set("hu");
		const { getByPlaceholderText, getByTestId } = renderIncognito();
		expect(
			getByPlaceholderText("Inkognitó · itt semmi nem marad meg"),
		).toBeInTheDocument();
		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-label",
			"Inkognitó bekapcsolva",
		);
	});

	it("opens a card from the face with the explanation and no switch", async () => {
		const { getByTestId, queryByTestId } = renderIncognito();

		expect(queryByTestId("incognito-popover")).toBeNull();
		await fireEvent.click(getByTestId("incognito-face"));

		const popover = getByTestId("incognito-popover");
		expect(popover).toHaveAttribute("role", "dialog");
		expect(popover).toHaveAttribute("id", "incognito-popover");
		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-expanded",
			"true",
		);
		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-controls",
			"incognito-popover",
		);
		expect(within(popover).getByText("Incognito is on")).toBeInTheDocument();
		expect(
			within(popover).getByText(
				"Nothing in this chat is remembered. It stays that way for the whole conversation.",
			),
		).toBeInTheDocument();

		// One-way: no switch anywhere in the card.
		expect(queryByTestId("incognito-popover-toggle")).toBeNull();
		expect(popover.querySelector('[role="switch"]')).toBeNull();

		const newChat = getByTestId("incognito-popover-new-chat");
		expect(within(newChat).getByText("New chat")).toBeInTheDocument();
		expect(
			within(popover).getByText("To be remembered again"),
		).toBeInTheDocument();
		// "New chat" takes focus, so Escape has somewhere to land.
		await waitFor(() => expect(document.activeElement).toBe(newChat));
	});

	it("'New chat' navigates away rather than turning incognito off, which cannot be done", async () => {
		const { getByTestId } = renderIncognito();

		await fireEvent.click(getByTestId("incognito-face"));
		await fireEvent.click(getByTestId("incognito-popover-new-chat"));

		await waitFor(() => {
			expect(gotoMock).toHaveBeenCalledWith("/");
		});
		// One-way: nothing in this flow ever PATCHes the flag false — there is
		// no client path left that sends it.
		expect(setConversationMemoryIncognitoMock).not.toHaveBeenCalled();
	});

	it("falls back to a direct PATCH if a locally-armed conversation's own flag has not caught up yet", async () => {
		const onMemoryIncognitoChange = vi.fn();
		const { getByTestId, rerender } = render(MessageInput, {
			props: {
				conversationId: null,
				memoryIncognito: true,
				onMemoryIncognitoChange,
			},
		});

		// Armed on the landing page before the conversation existed.
		expect(getByTestId("incognito-face")).toBeInTheDocument();

		// The conversation now exists, but its own memoryIncognito prop has
		// not caught up yet — the empty-conversation PATCH fallback
		// (spec §1) arms it directly rather than silently dropping the arm.
		await rerender({ conversationId: "conv-1", memoryIncognito: false });

		await waitFor(() => {
			expect(setConversationMemoryIncognitoMock).toHaveBeenCalledWith("conv-1");
		});
		await waitFor(() => {
			expect(onMemoryIncognitoChange).toHaveBeenCalledWith(true, "conv-1");
		});
		// One-way: the face never disappears, even though the prop briefly
		// read false mid-transition.
		expect(getByTestId("incognito-face")).toBeInTheDocument();
	});

	// The other half of the 2026-09-22 "New chat does not leave incognito"
	// bug. Bound to no conversation, the prop IS the landing page's armed
	// state, and "New chat" can disarm it — the composer used to have no way
	// down from true and went on showing the mask face and the incognito
	// placeholder over a landing page that had already let incognito go.
	it("follows the landing page back out of incognito while no conversation exists", async () => {
		const { getByTestId, queryByTestId, getByPlaceholderText, rerender } =
			render(MessageInput, {
				props: { conversationId: null, memoryIncognito: true },
			});

		expect(getByTestId("incognito-face")).toBeInTheDocument();

		await rerender({ conversationId: null, memoryIncognito: false });

		await waitFor(() => {
			expect(queryByTestId("incognito-face")).toBeNull();
		});
		expect(getByPlaceholderText("Type a message...")).toBeInTheDocument();
		// Nothing was asked of the server: there is no conversation to ask
		// about, and disarming one is not a thing that exists.
		expect(setConversationMemoryIncognitoMock).not.toHaveBeenCalled();
	});

	// One-way is untouched by the above: a conversation that EXISTS cannot be
	// walked back out of incognito, whatever a prop says.
	it("keeps an existing conversation incognito even if its own prop goes false", async () => {
		const { getByTestId, rerender } = render(MessageInput, {
			props: { conversationId: "conv-1", memoryIncognito: true },
		});

		expect(getByTestId("incognito-face")).toBeInTheDocument();

		await rerender({ conversationId: "conv-1", memoryIncognito: false });

		expect(getByTestId("incognito-face")).toBeInTheDocument();
	});

	it("opening the card puts the plus menu away, and the plus menu puts the card away", async () => {
		const { getByTestId } = renderIncognito();

		// The menus outro through svelte/transition, which jsdom never finishes,
		// so the triggers' aria-expanded is what says which surface is open.
		await openComposerMenu(getByTestId);
		expect(getByTestId("composer-tools-trigger")).toHaveAttribute(
			"aria-expanded",
			"true",
		);
		await fireEvent.click(getByTestId("incognito-face"));
		await tick();
		expect(getByTestId("composer-tools-trigger")).toHaveAttribute(
			"aria-expanded",
			"false",
		);
		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-expanded",
			"true",
		);
		expect(getByTestId("incognito-popover")).toBeInTheDocument();

		await openComposerMenu(getByTestId);
		expect(getByTestId("composer-tools-trigger")).toHaveAttribute(
			"aria-expanded",
			"true",
		);
		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-expanded",
			"false",
		);
	});

	it("closes on Escape and hands focus back to the face", async () => {
		const { getByTestId } = renderIncognito();

		await fireEvent.click(getByTestId("incognito-face"));
		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-expanded",
			"true",
		);

		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		await tick();

		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-expanded",
			"false",
		);
		expect(document.activeElement).toBe(getByTestId("incognito-face"));
	});

	it("closes on a press outside", async () => {
		const { getByTestId } = renderIncognito();

		await fireEvent.click(getByTestId("incognito-face"));
		await fireEvent.mouseDown(document.body);
		await tick();
		expect(getByTestId("incognito-face")).toHaveAttribute(
			"aria-expanded",
			"false",
		);
	});
});

// ADR 0044 Decision 1 — the composer's per-capability toggle rows are
// replaced by a single per-conversation "Connections" master toggle. It maps
// to the existing `enabledConnectionCapabilities` payload field: on sends
// the user's default-on capability set, off sends []. Only rendered at all
// when the user has any served capabilities.
// Connections redesign — the plug OPENS the account list; the master switch
// inside it is what turns connections on and off. These fixtures return no
// per-account list, so that switch is the same all-or-nothing control the
// plug itself used to be — which is exactly the fallback path being asserted.
async function flipConnections(plug: HTMLElement) {
	await fireEvent.click(plug);
	const popover = screen.getByTestId("connections-popover");
	await fireEvent.click(within(popover).getByRole("switch"));
}

describe("MessageInput Connections toggle", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		uiLanguage.set("en");
		selectedModel.set("model1");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
	});

	it("guides a person with no connections straight to their profile settings", async () => {
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			connections: [],
		});
		const { getByTestId } = render(MessageInput);
		await waitFor(() => expect(fetchActiveCapabilitiesMock).toHaveBeenCalled());
		const trigger = getByTestId("connections-toggle");
		await fireEvent.click(trigger);
		const dialog = screen.getByRole("dialog", { name: "Connections" });
		expect(within(dialog).queryByRole("switch")).toBeNull();
		await fireEvent.click(
			within(dialog).getByRole("button", { name: "Open Connections" }),
		);
		expect(gotoMock).toHaveBeenCalledWith("/settings?section=connections");
	});

	it("renders the toggle defaulting on, and sends the defaultOn set in the payload", async () => {
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar", "files"],
			defaultOn: ["files"],
			accounts: [],
		});
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole, getByTestId } = render(
			MessageInput,
			{ onSend: sendSpy },
		);

		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		const toggle = getByTestId("connections-toggle");
		expect(toggle).toHaveAttribute("aria-pressed", "true");

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "What's on my calendar files today?" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				enabledConnectionCapabilities: ["files"],
			}),
		);
	});

	it("turning the toggle off sends an empty capability array", async () => {
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar"],
			defaultOn: ["calendar"],
			accounts: [],
		});
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole, getByTestId } = render(
			MessageInput,
			{ onSend: sendSpy },
		);

		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		const toggle = getByTestId("connections-toggle");
		await flipConnections(toggle);
		expect(toggle).toHaveAttribute("aria-pressed", "false");

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Check my schedule" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({
				enabledConnectionCapabilities: [],
			}),
		);
	});

	it("defaults to on when switching to a different conversation with no remembered choice", async () => {
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar"],
			defaultOn: ["calendar"],
			accounts: [],
		});
		const { getByTestId, rerender } = render(MessageInput, {
			conversationId: "conv-1",
		});

		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		const toggle = getByTestId("connections-toggle");
		await flipConnections(toggle);
		expect(toggle).toHaveAttribute("aria-pressed", "false");

		await rerender({ conversationId: "conv-2" });

		expect(getByTestId("connections-toggle")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	it("localizes the toggle tooltip copy in Hungarian", async () => {
		uiLanguage.set("hu");
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar"],
			defaultOn: ["calendar"],
			accounts: [],
		});
		const { getByTestId } = render(MessageInput);

		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		const toggle = getByTestId("connections-toggle");
		// Everyday redesign: the label names the control AND its state, and
		// counts what is actually reaching this message.
		expect(toggle).toHaveAttribute(
			"aria-label",
			"Kapcsolatok — 1 közül 1 bekapcsolva ehhez az üzenethez",
		);

		await flipConnections(toggle);
		expect(toggle).toHaveAttribute(
			"aria-label",
			"Kapcsolatok — ehhez az üzenethez egy sincs bekapcsolva",
		);
	});

	it("remembers an off choice across the draft -> real conversation creation (no snap-back)", async () => {
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar"],
			defaultOn: ["calendar"],
			accounts: [],
		});
		const { getByTestId, rerender } = render(MessageInput);

		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		const toggle = getByTestId("connections-toggle");
		await flipConnections(toggle);
		expect(toggle).toHaveAttribute("aria-pressed", "false");

		// The draft becomes a real conversation (null -> id) — e.g. when a model
		// switch or the first send creates it. The choice must not snap back on.
		await rerender({ conversationId: "conv-created" });

		expect(getByTestId("connections-toggle")).toHaveAttribute(
			"aria-pressed",
			"false",
		);
		expect(
			localStorage.getItem("alfyai:composer:connectionsDisabled:conv-created"),
		).toBe("1");
	});

	it("restores a remembered off choice on mount (survives reload / navigation)", async () => {
		localStorage.setItem(
			"alfyai:composer:connectionsDisabled:conv-remembered",
			"1",
		);
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar"],
			defaultOn: ["calendar"],
			accounts: [],
		});
		const sendSpy = vi.fn();
		const { getByTestId, getByPlaceholderText, getByRole } = render(
			MessageInput,
			{ conversationId: "conv-remembered", onSend: sendSpy },
		);

		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		expect(getByTestId("connections-toggle")).toHaveAttribute(
			"aria-pressed",
			"false",
		);

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Check my schedule" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({ enabledConnectionCapabilities: [] }),
		);
	});

	it("restores each conversation's own remembered choice when switching back", async () => {
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar"],
			defaultOn: ["calendar"],
			accounts: [],
		});
		const { getByTestId, rerender } = render(MessageInput, {
			conversationId: "conv-a",
		});

		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		const toggle = getByTestId("connections-toggle");
		await flipConnections(toggle);
		expect(toggle).toHaveAttribute("aria-pressed", "false");

		// Switch to a different conversation (defaults on), then back to conv-a.
		await rerender({ conversationId: "conv-b" });
		expect(getByTestId("connections-toggle")).toHaveAttribute(
			"aria-pressed",
			"true",
		);

		await rerender({ conversationId: "conv-a" });
		expect(getByTestId("connections-toggle")).toHaveAttribute(
			"aria-pressed",
			"false",
		);
	});

	// "Ask me first": the person's answer starts a turn that is not a send of the composer,
	// and it must carry the connections a send would. So the composer hands the page the
	// function its own send uses for `enabledConnectionCapabilities`, beside the one that
	// waits for the connections to load (`onCapabilitiesReady`), and a send is built from
	// that same function.
	describe("the selection it hands up for a turn that is not its own send", () => {
		async function handedUp(onCapabilitiesReady = vi.fn()) {
			const view = render(MessageInput, { onCapabilitiesReady });
			await waitFor(() => {
				expect(onCapabilitiesReady).toHaveBeenCalledOnce();
			});
			const [ensureLoaded, enabledForSend] = onCapabilitiesReady.mock
				.calls[0] as [() => Promise<void>, () => string[] | undefined];
			return { ...view, ensureLoaded, enabledForSend };
		}

		it("is the selection once the connections have loaded, and the empty list when they are all switched off", async () => {
			fetchActiveCapabilitiesMock.mockResolvedValue({
				served: ["calendar", "files"],
				defaultOn: ["files"],
				accounts: [],
			});
			const { ensureLoaded, enabledForSend, getByTestId } = await handedUp();
			await ensureLoaded();

			expect(enabledForSend()).toEqual(["files"]);

			// Switched off, a send carries [] (the server then gives the turn no connections,
			// where saying nothing would leave it the person's defaults).
			await flipConnections(getByTestId("connections-toggle"));
			expect(enabledForSend()).toEqual([]);
		});

		it("says nothing before the connections have loaded, as a send does", async () => {
			let finishLoad: (value: unknown) => void = () => {};
			fetchActiveCapabilitiesMock.mockReturnValue(
				new Promise((resolve) => {
					finishLoad = resolve;
				}),
			);
			const sendSpy = vi.fn();
			const onCapabilitiesReady = vi.fn();
			const { getByPlaceholderText, getByRole } = render(MessageInput, {
				onCapabilitiesReady,
				onSend: sendSpy,
			});
			await waitFor(() => {
				expect(onCapabilitiesReady).toHaveBeenCalledOnce();
			});
			const [ensureLoaded, enabledForSend] = onCapabilitiesReady.mock
				.calls[0] as [() => Promise<void>, () => string[] | undefined];

			expect(enabledForSend()).toBeUndefined();
			await fireEvent.input(getByPlaceholderText("Type a message..."), {
				target: { value: "Check my schedule" },
			});
			await fireEvent.click(getByRole("button", { name: "Send message" }));
			expect(sendSpy.mock.calls[0][0].enabledConnectionCapabilities).toBe(
				undefined,
			);

			finishLoad({
				served: ["calendar"],
				defaultOn: ["calendar"],
				accounts: [],
			});
			await ensureLoaded();
			expect(enabledForSend()).toEqual(["calendar"]);
		});

		it("says nothing after a failed load, or when no connection is served, as a send does", async () => {
			fetchActiveCapabilitiesMock.mockRejectedValue(new Error("offline"));
			const failed = await handedUp();
			await failed.ensureLoaded();
			expect(failed.enabledForSend()).toBeUndefined();
			failed.unmount();

			fetchActiveCapabilitiesMock.mockReset().mockResolvedValue({
				served: [],
				defaultOn: [],
				accounts: [],
			});
			const none = await handedUp();
			await none.ensureLoaded();
			expect(none.enabledForSend()).toBeUndefined();
		});

		it("is what a send carries, whichever state the connections are in", async () => {
			fetchActiveCapabilitiesMock.mockResolvedValue({
				served: ["calendar", "files"],
				defaultOn: ["files"],
				accounts: [],
			});
			const sendSpy = vi.fn();
			const onCapabilitiesReady = vi.fn();
			const { getByPlaceholderText, getByRole, getByTestId } = render(
				MessageInput,
				{ onCapabilitiesReady, onSend: sendSpy },
			);
			await waitFor(() => {
				expect(onCapabilitiesReady).toHaveBeenCalledOnce();
			});
			const [ensureLoaded, enabledForSend] = onCapabilitiesReady.mock
				.calls[0] as [() => Promise<void>, () => string[] | undefined];
			await ensureLoaded();
			const type = (text: string) =>
				fireEvent.input(getByPlaceholderText("Type a message..."), {
					target: { value: text },
				});

			await type("First");
			await fireEvent.click(getByRole("button", { name: "Send message" }));
			expect(sendSpy.mock.calls[0][0].enabledConnectionCapabilities).toEqual(
				enabledForSend(),
			);

			await flipConnections(getByTestId("connections-toggle"));
			await type("Second");
			await fireEvent.click(getByRole("button", { name: "Send message" }));
			expect(sendSpy.mock.calls[1][0].enabledConnectionCapabilities).toEqual(
				enabledForSend(),
			);
			expect(enabledForSend()).toEqual([]);
		});
	});
});

// Issue 7.4 fix pass — the cloud-warning check + modal (previously local to
// this component) now live at the page level (see
// src/routes/(app)/chat/[conversationId]/+page.svelte's
// ensureCloudWarningAcked, and page-runtime.test.ts for the full
// check/modal/ack/cancel/regenerate/edit/retry scenarios). What remains
// local to MessageInput is the *contract* with its `beforeSend` prop: every
// dispatch (a fresh send AND a send queued behind an in-flight attachment
// upload) must await it before calling onSend, and must NOT clear the
// composer unless it resolves true.
describe("MessageInput send gate (beforeSend contract)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		selectedModel.set("model1");
		resetMaxFileUploadSize();
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
	});

	it("dispatches immediately when no beforeSend prop is provided (backward compatible default)", async () => {
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			onSend: sendSpy,
		});

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "No gate wired up" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(sendSpy).toHaveBeenCalledWith(
			expect.objectContaining({ message: "No gate wired up" }),
		);
	});

	it("awaits beforeSend before dispatching, and disables Send while it is pending", async () => {
		let resolveGate: ((proceed: boolean) => void) | undefined;
		const beforeSend = vi.fn(
			() =>
				new Promise<boolean>((resolve) => {
					resolveGate = resolve;
				}),
		);
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			onSend: sendSpy,
			beforeSend,
		});

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Gate me" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(beforeSend).toHaveBeenCalledTimes(1);
		expect(sendSpy).not.toHaveBeenCalled();
		await waitFor(() => {
			expect(
				(getByRole("button", { name: "Send message" }) as HTMLButtonElement)
					.disabled,
			).toBe(true);
		});

		resolveGate?.(true);
		await waitFor(() => {
			expect(sendSpy).toHaveBeenCalledWith(
				expect.objectContaining({ message: "Gate me" }),
			);
		});
	});

	it("does not dispatch and preserves the composer text when beforeSend resolves false", async () => {
		const beforeSend = vi.fn().mockResolvedValue(false);
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			onSend: sendSpy,
			beforeSend,
		});

		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(textarea, {
			target: { value: "Don't lose me" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		await waitFor(() => {
			expect(beforeSend).toHaveBeenCalledTimes(1);
		});
		expect(sendSpy).not.toHaveBeenCalled();
		expect(textarea.value).toBe("Don't lose me");

		// The gate is re-invoked from scratch on a fresh send — this composer
		// instance's own reentrancy guard (`sendPending`) only spans a single
		// beforeSend() call, not "forever after a cancel".
		await fireEvent.click(getByRole("button", { name: "Send message" }));
		await waitFor(() => {
			expect(beforeSend).toHaveBeenCalledTimes(2);
		});
	});

	it("does not call beforeSend a second time while the first call is still in flight (double-send race)", async () => {
		let resolveGate: ((proceed: boolean) => void) | undefined;
		const beforeSend = vi.fn(
			() =>
				new Promise<boolean>((resolve) => {
					resolveGate = resolve;
				}),
		);
		const sendSpy = vi.fn();
		const { getByPlaceholderText, getByRole } = render(MessageInput, {
			onSend: sendSpy,
			beforeSend,
		});

		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(input, { target: { value: "Race me" } });

		await fireEvent.click(getByRole("button", { name: "Send message" }));
		expect(beforeSend).toHaveBeenCalledTimes(1);

		// A second send via Ctrl+Enter (not blocked by the Send button's native
		// `disabled` the way a click would be) while the first gate call is
		// still unresolved must be a complete no-op.
		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
		await tick();

		expect(beforeSend).toHaveBeenCalledTimes(1);
		expect(sendSpy).not.toHaveBeenCalled();

		resolveGate?.(true);
		await waitFor(() => {
			expect(sendSpy).toHaveBeenCalledTimes(1);
		});
	});

	it("routes a send queued behind an in-flight attachment upload through beforeSend instead of dispatching directly", async () => {
		const beforeSend = vi.fn().mockResolvedValue(true);
		const sendSpy = vi.fn();
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const { container, getByPlaceholderText, getByText } = render(
			MessageInput,
			{
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onSend: sendSpy,
				onUploadFiles: uploadFilesHandler,
				beforeSend,
			},
		);

		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		await fireEvent.input(textarea, {
			target: { value: "Queued while uploading" },
		});
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "notes.pdf", { type: "application/pdf" })],
			},
		});

		await waitFor(() => {
			expect(getByText("Uploading file...")).toBeDefined();
		});

		await fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });

		await waitFor(() => {
			expect(
				getByText(
					"Message will send automatically when file processing finishes.",
				),
			).toBeDefined();
		});
		expect(beforeSend).not.toHaveBeenCalled();
		expect(sendSpy).not.toHaveBeenCalled();

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-queued-1",
					type: "source_document",
					retrievalClass: "durable",
					name: "notes.pdf",
					mimeType: "application/pdf",
					sizeBytes: 12,
					conversationId: "conv-1",
					summary: "OCR me",
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "normalized-queued-1",
				readinessError: null,
			},
		});

		await waitFor(() => {
			expect(beforeSend).toHaveBeenCalledTimes(1);
		});
		await waitFor(() => {
			expect(sendSpy).toHaveBeenCalledWith(
				expect.objectContaining({ message: "Queued while uploading" }),
			);
		});
	});
});

// "Long-document comfort" (owner-approved mockup, 2026-09-06), as reshaped by
// the chips redesign (owner-approved boards, 2026-09-15): the outline is a
// DISCLOSURE beside the attachment's chip rather than a panel stacked under
// it, and picking a section produces a QUOTE CHIP instead of pasting ~90
// characters of the document's prose into the sentence the user is writing.
// The quote is not lost — it is expanded back into the message on send.
describe("MessageInput long-document outline quoting", () => {
	it("opens the outline disclosure beside the chip and turns a section into a quote chip", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});

		const onSend = vi.fn();
		const { container, getByPlaceholderText, getByText, getByTestId } = render(
			MessageInput,
			{
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onUploadFiles: uploadFilesHandler,
				onSend,
			},
		);

		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		const file = new File(["contract text"], "contract.pdf", {
			type: "application/pdf",
		});
		await fireEvent.change(fileInput, { target: { files: [file] } });

		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-outline-1",
					type: "source_document",
					retrievalClass: "durable",
					name: "contract.pdf",
					mimeType: "application/pdf",
					sizeBytes: 12,
					conversationId: "conv-1",
					summary: "Contract",
					createdAt: Date.now(),
					updatedAt: Date.now(),
					tokenEstimate: 118_000,
					pageCount: 38,
					outline: [
						{
							level: 2,
							title: "Section 2.3 Break clause",
							offset: 0,
							preview: "Either party may terminate this agreement",
						},
					],
				},
				promptReady: true,
				promptArtifactId: "normalized-outline-1",
				readinessError: null,
			},
		});

		// The outline is closed until its disclosure is pressed — the chip row
		// stays one row high whatever is attached to it.
		await waitFor(() => {
			expect(getByTestId("attachment-outline-disclosure")).toBeDefined();
		});
		expect(container.querySelector(".attachment-outline-row")).toBeNull();

		await fireEvent.click(getByTestId("attachment-outline-disclosure"));
		await waitFor(() => {
			expect(getByText("Section 2.3 Break clause")).toBeDefined();
		});

		await fireEvent.click(getByText("Section 2.3 Break clause"));

		// A chip, not 90 characters in the textarea. The chip's label is the
		// section heading; the document's own prose stays out of the sentence.
		await waitFor(() => {
			expect(getByTestId("composer-chip-quote")).toBeDefined();
		});
		expect(textarea.value).toBe("");

		// ...and sending expands it back into the message, exactly the text
		// the old cursor-paste produced, with the typed sentence after it.
		await fireEvent.input(textarea, {
			target: { value: "Can we get out of this early?" },
		});
		await fireEvent.click(getByTestId("send-button"));

		await waitFor(() => {
			expect(onSend).toHaveBeenCalledWith(
				expect.objectContaining({
					message:
						"Section 2.3 Break clause: Either party may terminate this agreement…\n\nCan we get out of this early?",
				}),
			);
		});
	});

	it("removes a quote chip without touching the typed sentence", async () => {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});
		const {
			container,
			getByPlaceholderText,
			getByText,
			getByTestId,
			queryByTestId,
		} = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesHandler,
		});

		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(textarea, { target: { value: "Keep this text" } });

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["x"], "contract.pdf", { type: "application/pdf" })],
			},
		});
		completeUpload(doneCallback, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-outline-2",
					type: "source_document",
					retrievalClass: "durable",
					name: "contract.pdf",
					mimeType: "application/pdf",
					sizeBytes: 12,
					conversationId: "conv-1",
					summary: "Contract",
					createdAt: Date.now(),
					updatedAt: Date.now(),
					outline: [
						{
							level: 2,
							title: "Section 2.3 Break clause",
							offset: 0,
							preview: "Either party may terminate this agreement",
						},
					],
				},
				promptReady: true,
				promptArtifactId: "normalized-outline-2",
				readinessError: null,
			},
		});

		await waitFor(() => {
			expect(getByTestId("attachment-outline-disclosure")).toBeDefined();
		});
		await fireEvent.click(getByTestId("attachment-outline-disclosure"));
		await fireEvent.click(getByText("Section 2.3 Break clause"));
		await waitFor(() => {
			expect(getByTestId("composer-chip-quote")).toBeDefined();
		});

		await fireEvent.click(
			within(
				getByTestId("composer-chip-quote").parentElement as HTMLElement,
			).getByRole("button", { name: "Remove quote Section 2.3 Break clause" }),
		);

		await waitFor(() => {
			expect(queryByTestId("composer-chip-quote")).toBeNull();
		});
		expect(textarea.value).toBe("Keep this text");
	});
});

// ── Everyday redesign: Direction B's bar and the "+" menu ────────────
//
// The bar at rest is five controls and no more: "+", attach, accounts,
// thinking, send. What the old bar had that these assert is gone: the
// incognito icon (a normal, non-incognito conversation never grows a sixth
// face), the bare "0" bubble on the plug, and the ring that showed "0"
// before there was anything to measure.
describe("MessageInput composer bar (Direction B)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		uiLanguage.set("en");
		selectedModel.set("model1");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
	});

	it("rests as five controls, with no incognito face on a normal conversation", () => {
		const { getByTestId, queryByTestId } = render(MessageInput, {
			reasoningDepth: "quick",
		});

		expect(getByTestId("composer-tools-trigger")).toBeInTheDocument();
		expect(getByTestId("attach-toggle")).toBeInTheDocument();
		expect(getByTestId("connections-toggle")).toBeInTheDocument();
		expect(getByTestId("model-chip")).toBeInTheDocument();
		expect(getByTestId("send-button")).toBeInTheDocument();
		expect(queryByTestId("incognito-toggle")).toBeNull();
	});

	// A hold on a bar icon is how a phone asks for the tooltip it has no
	// hover to show. It is also what every mobile browser reads as "open the
	// context menu" — Android Chrome raises one at ~500ms, right on top of
	// the label, and iOS answers with the callout and the selection
	// magnifier. Both cancel the pointer, so the gesture that asked for the
	// label is the gesture that tears it down.
	it("does not let a long press raise the browser's own context menu", () => {
		const { getByTestId } = render(MessageInput, { reasoningDepth: "quick" });

		for (const testId of ["attach-toggle", "connections-toggle"]) {
			const event = new MouseEvent("contextmenu", {
				bubbles: true,
				cancelable: true,
			});
			getByTestId(testId).dispatchEvent(event);
			expect(event.defaultPrevented).toBe(true);
		}
	});

	it("leaves the composer's own text selectable — only the icons are held", () => {
		const { getByTestId } = render(MessageInput, { reasoningDepth: "quick" });
		const event = new MouseEvent("contextmenu", {
			bubbles: true,
			cancelable: true,
		});
		getByTestId("message-input").dispatchEvent(event);
		expect(event.defaultPrevented).toBe(false);
	});

	const ringContextStatus = {
		conversationId: "conv-1",
		userId: "user-1",
		estimatedTokens: 4200,
		promptTokens: 4200,
		promptTokensSource: "estimated" as const,
		maxContextTokens: 128000,
		thresholdTokens: 96000,
		targetTokens: 64000,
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
		updatedAt: Date.now(),
	};

	it("keeps the context ring away from a composer that is not in a chat", () => {
		const { container, queryByLabelText } = render(MessageInput);
		expect(queryByLabelText("No context yet")).toBeNull();
		expect(
			container.querySelector('[data-testid="context-usage-ring"]'),
		).toBeNull();
	});

	it("keeps the ring off the landing page's composer once its conversation is prepared", () => {
		// The landing page and a project make a conversation when the person types
		// and hand its id down while nothing has been sent: that is a draft, not
		// a chat, so there is nothing to measure.
		const { container } = render(MessageInput, {
			conversationId: "prepared-by-typing",
			ensureConversation: async () => "prepared-by-typing",
			draftText: "h",
		});
		expect(
			container.querySelector('[data-testid="context-usage-ring"]'),
		).toBeNull();
	});

	it("draws the ring in an open chat with the figure it has", () => {
		const { getByTestId } = render(MessageInput, {
			conversationId: "conv-1",
			contextStatus: ringContextStatus,
		});
		expect(getByTestId("context-usage-ring")).toHaveAttribute(
			"title",
			"3% of this chat's room used",
		);
	});

	it("draws the ring in an older chat nothing has measured yet, in its empty state", () => {
		const { getByTestId } = render(MessageInput, {
			conversationId: "older-chat",
			contextStatus: null,
		});
		expect(getByTestId("context-usage-ring")).toHaveAttribute(
			"title",
			"Room used shows after the next reply",
		);
	});

	it("tells the Room used card the model costs nothing, from the list it loads", async () => {
		// A self-hosted model with no price and no tick: the chat page's own list has
		// no price fields, so the composer's own (the one the model chip reads) is
		// the only place that can say it is free.
		selectedModel.set("provider:home:flash");
		fetchAvailableModelsMock.mockResolvedValueOnce({
			providers: [
				{
					id: "home",
					name: "home",
					displayName: "At home",
					iconAssetId: null,
					iconUrl: null,
					processingRegionCode: null,
					privacyPolicyUrl: null,
					allowsPersonalData: true,
					models: [
						{
							id: "provider:home:flash",
							displayName: "Flash",
							iconUrl: null,
							guideNoteEn: null,
							guideNoteHu: null,
							guideBadge: null,
							guideNoCost: false,
							estimatedTokensPerSecond: null,
							maxModelContext: null,
							inputUsdMicrosPer1m: 0,
							outputUsdMicrosPer1m: 0,
							supportsReasoningControls: true,
							supportsImages: false,
						},
					],
				},
			],
			modelAliases: {},
		});
		const { getByTestId, findByText } = render(MessageInput, {
			conversationId: "conv-1",
			contextStatus: ringContextStatus,
			totalCostUsd: 0,
			lastTurnCostUsd: 0,
		});
		await fireEvent.click(getByTestId("context-usage-ring"));
		expect(await findByText("Cost: Free")).toBeVisible();
	});

	it("shows no count bubble on the accounts icon when nothing is on", async () => {
		const { getByTestId } = render(MessageInput);
		await waitFor(() => {
			expect(fetchActiveCapabilitiesMock).toHaveBeenCalled();
		});
		const accounts = getByTestId("connections-toggle");
		expect(accounts.querySelector(".count-badge")).toBeNull();
		expect(accounts).toHaveAttribute("aria-pressed", "false");
	});

	it("shows the count, and the on-state, once accounts are on", async () => {
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: ["calendar", "files"],
			defaultOn: ["calendar", "files"],
			accounts: [],
		});
		const { getByTestId } = render(MessageInput);
		await waitFor(() => {
			expect(
				getByTestId("connections-toggle").querySelector(".count-badge")
					?.textContent,
			).toBe("2");
		});
		expect(getByTestId("connections-toggle")).toHaveAttribute(
			"aria-pressed",
			"true",
		);
	});

	it("fills the attach icon while a file is on the message, and names it", () => {
		const { getByTestId } = render(MessageInput, {
			attachmentsEnabled: true,
			conversationId: "conv-1",
			draftVersion: 1,
			draftAttachments: [
				{
					artifact: {
						id: "artifact-bar",
						type: "source_document",
						retrievalClass: "durable",
						name: "battery-draft-b.pdf",
						mimeType: "application/pdf",
						sizeBytes: 12,
						conversationId: "conv-1",
						summary: null,
						createdAt: Date.now(),
						updatedAt: Date.now(),
					},
					promptReady: true,
					promptArtifactId: "normalized-bar",
					readinessError: null,
				},
			],
		});

		const attach = getByTestId("attach-toggle");
		expect(attach).toHaveAttribute("aria-pressed", "true");
		expect(attach).toHaveAttribute("title", "Attached — 1 on this message");
	});

	it("names the attach control and its empty state at rest", () => {
		const { getByTestId } = render(MessageInput, {
			attachmentsEnabled: true,
			conversationId: "conv-1",
		});
		expect(getByTestId("attach-toggle")).toHaveAttribute(
			"title",
			"Attach a file",
		);
	});

	it("says so plainly when uploads are unavailable", () => {
		const { getByTestId } = render(MessageInput, { attachmentsEnabled: false });
		expect(getByTestId("attach-toggle")).toHaveAttribute(
			"title",
			"File uploads are unavailable",
		);
	});
});

describe("MessageInput composer menu", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		uiLanguage.set("en");
		selectedModel.set("model1");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
	});

	it("opens as a menu and puts focus on its first row", async () => {
		const { getByTestId } = render(MessageInput);
		const menu = await openComposerMenu(getByTestId);
		expect(menu).toHaveAttribute("role", "menu");
		await waitFor(() => {
			expect(document.activeElement).toBe(getByTestId("composer-menu-attach"));
		});
	});

	it("walks with the arrow keys and wraps at both ends", async () => {
		const { getByTestId } = render(MessageInput, { reasoningDepth: "quick" });
		const menu = await openComposerMenu(getByTestId);
		await waitFor(() => {
			expect(document.activeElement).toBe(getByTestId("composer-menu-attach"));
		});

		await fireEvent.keyDown(menu, { key: "ArrowDown" });
		await waitFor(() => {
			expect(document.activeElement).toBe(getByTestId("composer-menu-library"));
		});

		await fireEvent.keyDown(menu, { key: "ArrowUp" });
		await waitFor(() => {
			expect(document.activeElement).toBe(getByTestId("composer-menu-attach"));
		});

		// Up from the first row lands on the last, rather than dead-ending.
		await fireEvent.keyDown(menu, { key: "End" });
		const last = document.activeElement;
		await fireEvent.keyDown(menu, { key: "Home" });
		await waitFor(() => {
			expect(document.activeElement).toBe(getByTestId("composer-menu-attach"));
		});
		expect(last).not.toBe(getByTestId("composer-menu-attach"));
	});

	// The menu is dismissed and focus goes back to the control that opened it.
	// Asserted through aria-expanded rather than the node's removal: the menu
	// plays an out transition, and jsdom never fires the animationend that
	// ends it, so the element lingers in the DOM long after the menu is
	// closed. That the transition itself collapses under reduced motion is
	// covered by reduced-motion-transitions.regression.test.ts.
	it("closes on Escape and hands focus back to the plus", async () => {
		const { getByTestId } = render(MessageInput);
		await openComposerMenu(getByTestId);
		expect(getByTestId("composer-tools-trigger")).toHaveAttribute(
			"aria-expanded",
			"true",
		);

		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
		await tick();

		expect(getByTestId("composer-tools-trigger")).toHaveAttribute(
			"aria-expanded",
			"false",
		);
		await waitFor(() => {
			expect(document.activeElement).toBe(
				getByTestId("composer-tools-trigger"),
			);
		});
	});

	// Was written against the Web search row, which the menu no longer has,
	// then against the incognito row, which the menu no longer has either
	// (incognito redesign, one-way — see MessageInput.test.ts's own
	// "incognito menu row" describe block). Thinking is the switch every
	// deployment shows, so it is the one that can stand for the rule.
	it("flips a switch row in place and stays open", async () => {
		// Thinking is controlled (reasoningDepth in, onReasoningDepthChange
		// out) rather than holding its own state, so the click is answered
		// with a rerender carrying the new depth — same pattern as the
		// toolbar's own thinking-toggle tests above.
		const reasoningDepthChangeSpy = vi.fn();
		const { getByTestId, queryByTestId, rerender } = render(MessageInput, {
			reasoningDepth: "quick",
			onReasoningDepthChange: reasoningDepthChangeSpy,
		});
		await openComposerMenu(getByTestId);

		const thinking = getByTestId("thinking-toggle");
		expect(thinking).toHaveAttribute("aria-checked", "false");

		await fireEvent.click(thinking);

		expect(reasoningDepthChangeSpy).toHaveBeenCalledWith("thorough");
		expect(queryByTestId("composer-tools-menu")).not.toBeNull();

		await rerender({
			reasoningDepth: "thorough",
			onReasoningDepthChange: reasoningDepthChangeSpy,
		});
		expect(getByTestId("thinking-toggle")).toHaveAttribute(
			"aria-checked",
			"true",
		);
		// Flipping it did not close the menu.
		expect(queryByTestId("composer-tools-menu")).not.toBeNull();
	});

	// The switch is gone; the capability is not — "/web selects a one-turn Web
	// search" above still passes, and the chip it raises is still how you see
	// and cancel the force.
	it("no longer offers a Web search switch", async () => {
		const { getByTestId, queryByTestId, queryByRole } = render(MessageInput);
		await openComposerMenu(getByTestId);

		expect(queryByTestId("composer-menu-web-search")).toBeNull();
		expect(queryByRole("menuitemcheckbox", { name: "Web search" })).toBeNull();
	});

	it("says how many skills are available once the menu has asked", async () => {
		discoverSkillsMock.mockResolvedValue([
			{
				id: "s1",
				ownership: "user",
				skillKind: "skill",
				displayName: "Invoice reply",
				description: "Answers an invoice question in your usual wording.",
			},
			{
				id: "s2",
				ownership: "user",
				skillKind: "skill",
				displayName: "Reply tone",
				description: "Matches the tone you use with that person.",
			},
		]);
		const { getByTestId } = render(MessageInput);
		await openComposerMenu(getByTestId);

		await waitFor(() => {
			expect(getByTestId("composer-menu-skills")).toHaveTextContent(
				"2 available",
			);
		});
	});

	// The plug on the bar owns the accounts: it opens the per-account
	// popover, carries the count, and holds the way through to Settings. The
	// menu behind the plus used to carry a second copy of all three, which
	// meant two places showing one state — and the copy behind the plus was
	// the one you could not read the count on.
	it("holds nothing about connections — the plug on the bar owns them", async () => {
		const { getByTestId, queryByTestId } = render(MessageInput);
		await openComposerMenu(getByTestId);

		expect(queryByTestId("composer-menu-manage-connections")).toBeNull();
		expect(queryByTestId("composer-menu-connections-master")).toBeNull();
		expect(getByTestId("connections-toggle")).toBeInTheDocument();
	});
});

// Phase 3 — the chip says what the extraction ledger says, and nothing else
// says anything. The old behaviour this replaces was a 900 ms `setTimeout`
// that flipped the label to "Extracting document text…" whether or not any
// extraction was happening.
describe("MessageInput extraction chips", () => {
	function artifact(overrides: Record<string, unknown> = {}) {
		return {
			id: "artifact-1",
			type: "source_document",
			retrievalClass: "durable",
			name: "scan.pdf",
			mimeType: "application/pdf",
			sizeBytes: 128,
			conversationId: "conv-1",
			summary: null,
			createdAt: Date.now(),
			updatedAt: Date.now(),
			...overrides,
		} as PendingAttachment["artifact"];
	}

	function extractionJob(
		overrides: Partial<DocumentExtractionJobDTO> = {},
	): DocumentExtractionJobDTO {
		return {
			id: "job-1",
			sourceArtifactId: "artifact-1",
			normalizedArtifactId: null,
			status: "queued",
			intakeRoute: "mineru",
			fileName: "scan.pdf",
			attemptCount: 0,
			maxAttempts: 3,
			retryable: false,
			cancelable: true,
			error: null,
			createdAt: Date.now(),
			updatedAt: Date.now(),
			startedAt: null,
			legacy: false,
			...overrides,
		};
	}

	function readiness(
		overrides: Partial<AttachmentReadinessSnapshot> & { artifactId: string },
	): AttachmentReadinessSnapshot {
		return {
			promptReady: false,
			promptArtifactId: null,
			readinessError:
				"This file was uploaded, but no usable readable text could be prepared for chat from it.",
			readinessErrorCode: "no_usable_text",
			...overrides,
		};
	}

	function renderComposer() {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const uploadFilesHandler = vi.fn((payload: UploadFilesPayload) => {
			doneCallback = payload.done;
		});
		const rendered = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesHandler,
		});
		return {
			...rendered,
			uploadFilesHandler,
			done: (result: UploadDoneResult) => completeUpload(doneCallback, result),
		};
	}

	async function pickFile(container: HTMLElement, name = "scan.pdf") {
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], name, { type: "application/pdf" })],
			},
		});
	}

	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [],
			readiness: [],
		});
	});

	it("shows a chip for the file before the upload POST resolves", async () => {
		const { container, getByTestId, queryByRole } = renderComposer();

		await pickFile(container);

		// No artifact id exists yet: the chip is keyed on a client id and is
		// the only thing on screen that knows a file is on its way.
		await waitFor(() => {
			expect(getByTestId("composer-chip-upload")).toHaveTextContent("scan.pdf");
		});
		expect(getByTestId("composer-chip-upload")).toHaveTextContent("Uploading…");
		// The spinner stands where the X will be, and there is no X yet.
		expect(getByTestId("composer-chip-upload")).toHaveAttribute(
			"aria-busy",
			"true",
		);
		expect(getByTestId("composer-chip-busy")).toBeInTheDocument();
		expect(queryByRole("button", { name: /remove scan\.pdf/i })).toBeNull();
		// The visual spinner is decorative; this is what a screen reader hears.
		expect(getByTestId("composer-chip-upload")).toHaveTextContent(
			"Uploading scan.pdf",
		);
	});

	it("swaps the optimistic chip for the real one when the upload lands", async () => {
		const { container, getByTestId, queryByTestId, done } = renderComposer();

		await pickFile(container);
		await waitFor(() =>
			expect(getByTestId("composer-chip-upload")).toBeTruthy(),
		);

		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "queued" }),
			},
		});

		await waitFor(() => {
			expect(queryByTestId("composer-chip-upload")).toBeNull();
		});
		const chip = getByTestId("composer-chip-attachment");
		expect(chip).toHaveTextContent("Waiting to be read");
		// A queued job is busy too: spinner in the X's slot, no removal.
		expect(chip).toHaveAttribute("aria-busy", "true");
		expect(chip.querySelector(".composer-chip__remove")).toBeNull();
	});

	it("walks the real phases from the DTO the poller reports", async () => {
		const { container, getByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "queued" }),
			},
		});

		await waitFor(() => {
			expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
				"Waiting to be read",
			);
		});

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [extractionJob({ status: "parsing" })],
			readiness: [],
		});
		await waitFor(
			() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"Reading…",
				);
			},
			{ timeout: 4000 },
		);

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [extractionJob({ status: "indexing" })],
			readiness: [],
		});
		await waitFor(
			() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"Filing…",
				);
			},
			{ timeout: 4000 },
		);

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			],
			readiness: [],
		});
		await waitFor(
			() => {
				expect(getByTestId("composer-chip-attachment")).not.toHaveTextContent(
					"Filing…",
				);
			},
			{ timeout: 4000 },
		);
	});

	it("keeps the X off a pending chip and gives it back when the ledger settles", async () => {
		const { container, getByTestId, queryByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "parsing" }),
			},
		});

		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		expect(chip).toHaveAttribute("aria-busy", "true");
		expect(chip).toHaveTextContent("Reading…");
		expect(
			chip.querySelector('[data-testid="composer-chip-busy"]'),
		).not.toBeNull();
		expect(chip.querySelector(".composer-chip__remove")).toBeNull();
		expect(queryByTestId("composer-chip-failure-details")).toBeNull();

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			],
			readiness: [],
		});
		await waitFor(
			() => {
				const settled = getByTestId("composer-chip-attachment");
				expect(settled).not.toHaveAttribute("aria-busy", "true");
				expect(settled.querySelector(".composer-chip__remove")).not.toBeNull();
			},
			{ timeout: 4000 },
		);
		expect(queryByTestId("composer-chip-failure-details")).toBeNull();
	});

	// A model that can see needs no extracted text to be shown a picture, so
	// with such a model selected, a photo the reader found no text in is not a
	// failure: its chip says so as a plain fact and Send stays open. The model
	// list is the one the composer already loads for the thinking toggle, and the
	// photo is judged by the send gate's own rule (a picture the server decodes).
	describe("a picture, with a model that can see selected", () => {
		function modelList(supportsImages: boolean): AvailableModelsResponse {
			return {
				providers: [
					{
						id: "p1",
						name: "p1",
						displayName: "Provider 1",
						iconAssetId: null,
						iconUrl: null,
						processingRegionCode: null,
						privacyPolicyUrl: null,
						models: [
							{
								id: "provider:p1:seer",
								displayName: "Seer",
								iconUrl: null,
								guideNoteEn: null,
								guideNoteHu: null,
								guideBadge: null,
								guideNoCost: false,
								estimatedTokensPerSecond: null,
								maxModelContext: null,
								inputUsdMicrosPer1m: 0,
								outputUsdMicrosPer1m: 0,
								supportsReasoningControls: true,
								supportsImages,
							},
						],
					},
				],
				modelAliases: {},
			};
		}

		const noTextJob = (fileName: string) =>
			extractionJob({
				sourceArtifactId: "file-1",
				fileName,
				status: "failed",
				retryable: false,
				cancelable: false,
				error: { code: "empty_result", message: "nothing readable" },
			});

		beforeEach(() => {
			selectedModel.set("provider:p1:seer");
		});

		afterEach(() => {
			selectedModel.set("model1");
		});

		async function attach(
			name: string,
			mimeType: string,
			job: DocumentExtractionJobDTO,
		) {
			const rendered = renderComposer();
			// By element, not by placeholder: the placeholder is in the UI language.
			await fireEvent.input(
				rendered.container.querySelector("textarea") as HTMLTextAreaElement,
				{ target: { value: "What is in this?" } },
			);
			await pickFile(rendered.container, name);
			rendered.done({
				success: true,
				attachment: {
					artifact: artifact({ id: "file-1", name, mimeType }),
					promptReady: false,
					promptArtifactId: null,
					readinessError: null,
					extraction: job,
				},
			});
			return rendered;
		}

		it("says there is no text in the image, and leaves Send open", async () => {
			fetchAvailableModelsMock.mockResolvedValueOnce(modelList(true));
			const { getByLabelText, getByTestId, queryByTestId } = await attach(
				"photo.jpg",
				"image/jpeg",
				noTextJob("photo.jpg"),
			);

			const chip = await waitFor(() => {
				const found = getByTestId("composer-chip-attachment");
				expect(found).toHaveTextContent("No text in this image");
				return found;
			});
			expect(chip).not.toHaveTextContent("No readable text found");
			expect(chip).not.toHaveAttribute("aria-busy", "true");
			expect(chip.querySelector(".composer-chip__remove")).not.toBeNull();
			expect(getByLabelText("Send message")).not.toBeDisabled();
			expect(queryByTestId("composer-chip-failure-details")).toBeNull();
		});

		it("says it in Hungarian too", async () => {
			uiLanguage.set("hu");
			try {
				fetchAvailableModelsMock.mockResolvedValueOnce(modelList(true));
				const { getByTestId } = await attach(
					"photo.jpg",
					"image/jpeg",
					noTextJob("photo.jpg"),
				);

				await waitFor(() => {
					expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
						"Nincs szöveg a képen",
					);
				});
			} finally {
				uiLanguage.set("en");
			}
		});

		// Task 20, live on ai.dev: the system default is the legacy id "model1",
		// which the server runs on the provider row named after it. The list
		// names that row by its own id, so the composer must read "model1"
		// through the server's alias for it, as the send gate does.
		it("reads a legacy default id through the server's alias for it", async () => {
			selectedModel.set("model1");
			fetchAvailableModelsMock.mockResolvedValueOnce({
				...modelList(true),
				modelAliases: { model1: "provider:p1:seer" },
			});
			const { getByLabelText, getByTestId } = await attach(
				"photo.jpg",
				"image/jpeg",
				noTextJob("photo.jpg"),
			);

			await waitFor(() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"No text in this image",
				);
			});
			expect(getByLabelText("Send message")).not.toBeDisabled();
		});

		it("keeps the failure and the closed Send when the selected model cannot see", async () => {
			fetchAvailableModelsMock.mockResolvedValueOnce(modelList(false));
			const { getByLabelText, getByTestId } = await attach(
				"photo.jpg",
				"image/jpeg",
				noTextJob("photo.jpg"),
			);

			const chip = await waitFor(() => {
				const found = getByTestId("composer-chip-attachment");
				expect(found).toHaveTextContent("No readable text found");
				return found;
			});
			expect(chip).not.toHaveTextContent("No text in this image");
			expect(getByLabelText("Send message")).toBeDisabled();
		});

		it("keeps the old gate when an Atlas report is selected: its sources are read as text", async () => {
			fetchAvailableModelsMock.mockResolvedValueOnce(modelList(true));
			let finishUpload: ((result: UploadDoneResult) => void) | null = null;
			const rendered = render(MessageInput, {
				conversationId: "conv-1",
				attachmentsEnabled: true,
				atlasAvailability: { enabled: true, configured: true },
				onUploadFiles: (payload: UploadFilesPayload) => {
					finishUpload = payload.done;
				},
			});
			const { getByLabelText, getByRole, getByTestId } = rendered;
			await fireEvent.input(
				rendered.container.querySelector("textarea") as HTMLTextAreaElement,
				{ target: { value: "Research this" } },
			);
			await pickFile(rendered.container, "photo.jpg");
			completeUpload(finishUpload, {
				success: true,
				attachment: {
					artifact: artifact({
						id: "file-1",
						name: "photo.jpg",
						mimeType: "image/jpeg",
					}),
					promptReady: false,
					promptArtifactId: null,
					readinessError: null,
					extraction: noTextJob("photo.jpg"),
				},
			});
			// An ordinary turn excuses the picture, once the model list has loaded.
			await waitFor(() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"No text in this image",
				);
			});
			expect(getByLabelText("Send message")).not.toBeDisabled();

			await fireEvent.click(
				getByRole("button", { name: "Open composer tools" }),
			);
			await fireEvent.click(getByRole("menuitem", { name: "Atlas report" }));
			await fireEvent.click(
				within(
					within(
						getByRole("region", { name: "Choose an Atlas profile" }),
					).getByRole("listbox", { name: "Atlas profile" }),
				).getByRole("option", { name: "In-Depth" }),
			);

			await waitFor(() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"No readable text found",
				);
			});
			expect(getByLabelText("Send message")).toBeDisabled();
		});

		it("keeps the failure and the closed Send for a PDF with the same verdict", async () => {
			fetchAvailableModelsMock.mockResolvedValueOnce(modelList(true));
			const { getByLabelText, getByTestId } = await attach(
				"scan.pdf",
				"application/pdf",
				noTextJob("scan.pdf"),
			);

			const chip = await waitFor(() => {
				const found = getByTestId("composer-chip-attachment");
				expect(found).toHaveTextContent("No readable text found");
				return found;
			});
			expect(chip).not.toHaveTextContent("No text in this image");
			expect(getByLabelText("Send message")).toBeDisabled();
		});

		it("keeps the failure and the closed Send for a BMP, which the server cannot show a model", async () => {
			fetchAvailableModelsMock.mockResolvedValueOnce(modelList(true));
			const { getByLabelText, getByTestId } = await attach(
				"scan.bmp",
				"image/bmp",
				noTextJob("scan.bmp"),
			);

			await waitFor(() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"No readable text found",
				);
			});
			expect(getByLabelText("Send message")).toBeDisabled();
		});

		it("does not hold Send for a picture the reader is still at", async () => {
			fetchAvailableModelsMock.mockResolvedValueOnce(modelList(true));
			const { getByLabelText, getByTestId } = await attach(
				"photo.jpg",
				"image/jpeg",
				extractionJob({
					sourceArtifactId: "file-1",
					fileName: "photo.jpg",
					status: "parsing",
				}),
			);

			await waitFor(() => {
				expect(getByLabelText("Send message")).not.toBeDisabled();
			});
			const chip = getByTestId("composer-chip-attachment");
			// The reading goes on in the background and says so, quietly; the
			// picture itself can be removed, since nothing is waiting on it.
			expect(chip).toHaveTextContent("Reading…");
			expect(chip).not.toHaveAttribute("aria-busy", "true");
			expect(chip.querySelector(".composer-chip__remove")).not.toBeNull();
		});

		it("announces the fact to a screen reader, as the chip says it", async () => {
			fetchAvailableModelsMock.mockResolvedValueOnce(modelList(true));
			const { getByTestId } = await attach(
				"photo.jpg",
				"image/jpeg",
				extractionJob({
					sourceArtifactId: "file-1",
					fileName: "photo.jpg",
					status: "parsing",
				}),
			);
			const announcer = await waitFor(() =>
				getByTestId("composer-extraction-announcer"),
			);
			expect(announcer).toHaveTextContent("");

			fetchExtractionStatusMock.mockResolvedValue({
				jobs: [noTextJob("photo.jpg")],
				readiness: [],
			});

			await waitFor(
				() => {
					expect(announcer).toHaveTextContent(
						"photo.jpg: No text in this image",
					);
				},
				{ timeout: 4000 },
			);
		});

		it("holds Send for the same picture before the model list has said the model can see", async () => {
			// The list is still loading: until it says so, the composer assumes the
			// model cannot see, which is the cautious answer.
			let release: (value: AvailableModelsResponse) => void = () => {};
			fetchAvailableModelsMock.mockReturnValueOnce(
				new Promise<AvailableModelsResponse>((resolve) => {
					release = resolve;
				}),
			);
			const { getByLabelText, getByTestId } = await attach(
				"photo.jpg",
				"image/jpeg",
				noTextJob("photo.jpg"),
			);

			await waitFor(() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"No readable text found",
				);
			});
			expect(getByLabelText("Send message")).toBeDisabled();

			release(modelList(true));
			await waitFor(() => {
				expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
					"No text in this image",
				);
			});
			expect(getByLabelText("Send message")).not.toBeDisabled();
		});
	});

	// A late terminal success can still be unusable: extraction finished, but
	// the normalized text is too thin to send. The status endpoint now carries
	// the verdict beside the job, and the chip must take it — a green success
	// with Send open is the silent success this response exists to end.
	it("shows a late succeeded job with unusable text as a failure", async () => {
		const {
			container,
			getByLabelText,
			getByPlaceholderText,
			getByTestId,
			done,
		} = renderComposer();
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Use this file" },
		});
		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "queued" }),
			},
		});

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			],
			readiness: [readiness({ artifactId: "artifact-1" })],
		});

		const chip = await waitFor(
			() => {
				const settled = getByTestId("composer-chip-attachment");
				expect(settled).toHaveTextContent("No usable text");
				return settled;
			},
			{ timeout: 4000 },
		);
		expect(chip).not.toHaveAttribute("aria-busy", "true");
		expect(getByLabelText("Send message")).toBeDisabled();

		await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
		const details = await waitFor(() =>
			getByTestId("composer-chip-failure-details"),
		);
		expect(details).toHaveTextContent(
			"This file was uploaded, but no usable readable text could be prepared for chat from it.",
		);
	});

	// The poller could not see this one: the upload response already carried
	// the terminal success, so nothing is unsettled and no poll would ever ask
	// again. This is the mixed-version/deploy-window defense: the current
	// upload route re-resolves readiness after a terminal verdict, but a
	// response minted by an older route (or one that answered before the
	// readiness write landed) still carries the pre-job "still preparing"
	// sentence. The content verdict lives on the status endpoint, so the
	// composer asks exactly once for it.
	it("asks once for the readiness a succeeded upload response could not know", async () => {
		const {
			container,
			getByLabelText,
			getByPlaceholderText,
			getByTestId,
			done,
		} = renderComposer();
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Use this file" },
		});
		await pickFile(container);

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			],
			readiness: [readiness({ artifactId: "artifact-1" })],
		});

		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError:
					"This file is still being prepared for chat. Wait a moment and send it again.",
				readinessErrorCode: "still_preparing",
				extraction: extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			},
		});

		const chip = await waitFor(
			() => {
				const settled = getByTestId("composer-chip-attachment");
				expect(settled).toHaveTextContent("No usable text");
				return settled;
			},
			{ timeout: 4000 },
		);
		expect(chip).not.toHaveAttribute("aria-busy", "true");
		expect(getByLabelText("Send message")).toBeDisabled();
		// One extra status read, not a poll loop: the job is terminal, so the
		// only reason any request happened is the one-shot refresh.
		expect(fetchExtractionStatusMock).toHaveBeenCalledTimes(1);
		expect(fetchExtractionStatusMock.mock.calls[0]?.[0]).toEqual([
			"artifact-1",
		]);
	});

	// The other half of the same contract: a verdict that says the text IS
	// usable settles the chip back to an ordinary attachment — X back, Send
	// open — instead of leaving it dashed and blocked.
	it("restores the X and Send when the readiness verdict is ready", async () => {
		const {
			container,
			getByLabelText,
			getByPlaceholderText,
			getByTestId,
			queryByTestId,
			done,
		} = renderComposer();
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Use this file" },
		});
		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "queued" }),
			},
		});

		await waitFor(() => expect(getByLabelText("Send message")).toBeDisabled());

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			],
			readiness: [
				readiness({
					artifactId: "artifact-1",
					promptReady: true,
					promptArtifactId: "normalized-1",
					readinessError: null,
					readinessErrorCode: null,
				}),
			],
		});

		const settled = await waitFor(
			() => {
				const chip = getByTestId("composer-chip-attachment");
				expect(chip.querySelector(".composer-chip__remove")).not.toBeNull();
				return chip;
			},
			{ timeout: 4000 },
		);
		expect(settled).not.toHaveAttribute("aria-busy", "true");
		expect(getByLabelText("Send message")).not.toBeDisabled();
		expect(queryByTestId("composer-chip-failure-details")).toBeNull();
	});

	// The same gap on the restore path: a draft saved mid-extraction can carry
	// a terminal success whose content verdict was never persisted with it.
	// The draft effect runs before the poller exists, so `onMount` has to ask
	// once after creating it — and the one-shot guard must still cap it at one.
	it("asks once for the readiness of a restored draft's terminal success", async () => {
		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			],
			readiness: [readiness({ artifactId: "artifact-1" })],
		});

		const { getByTestId } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: vi.fn(),
			draftVersion: 1,
			draftText: "Summarise this",
			draftAttachments: [
				{
					artifact: artifact(),
					promptReady: false,
					promptArtifactId: null,
					readinessError:
						"This file is still being prepared for chat. Wait a moment and send it again.",
					readinessErrorCode: "still_preparing",
					extraction: extractionJob({
						status: "succeeded",
						cancelable: false,
						normalizedArtifactId: "normalized-1",
					}),
				},
			],
		});

		const chip = await waitFor(
			() => {
				const settled = getByTestId("composer-chip-attachment");
				expect(settled).toHaveTextContent("No usable text");
				return settled;
			},
			{ timeout: 4000 },
		);
		expect(chip).not.toHaveAttribute("aria-busy", "true");
		expect(fetchExtractionStatusMock).toHaveBeenCalledTimes(1);
		expect(fetchExtractionStatusMock.mock.calls[0]?.[0]).toEqual([
			"artifact-1",
		]);
	});

	// A queued send waits for file processing to finish on its own. A FAILED
	// read never finishes on its own, so the queued intent has to be dropped —
	// otherwise it fires later, when removing the failed chip happens to reopen
	// the gate, and sends a message the user queued for a file that was never
	// used.
	it("drops a queued send when the attachment it was waiting for fails", async () => {
		const sendSpy = vi.fn();
		const dones: Array<(result: UploadDoneResult) => void> = [];
		const {
			container,
			getAllByTestId,
			getByPlaceholderText,
			getByText,
			queryByText,
		} = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onSend: sendSpy,
			onUploadFiles: (payload: UploadFilesPayload) => {
				dones.push(payload.done);
			},
		});
		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(textarea, {
			target: { value: "Send when ready" },
		});

		// Attachment 1 is ready and STAYS after the failed one is removed —
		// which is what used to reopen the gate for a stale queued send.
		await pickFile(container, "ready.pdf");
		completeUpload(dones[0] ?? null, {
			success: true,
			attachment: {
				artifact: artifact({ id: "artifact-ready", name: "ready.pdf" }),
				promptReady: true,
				promptArtifactId: "normalized-ready",
				readinessError: null,
			},
		});
		await waitFor(() =>
			expect(getAllByTestId("composer-chip-attachment")).toHaveLength(1),
		);

		// Attachment 2 is still being read, so the send queues behind it.
		await pickFile(container, "scan.pdf");
		completeUpload(dones[1] ?? null, {
			success: true,
			attachment: {
				artifact: artifact({ id: "artifact-busy", name: "scan.pdf" }),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					sourceArtifactId: "artifact-busy",
					status: "parsing",
				}),
			},
		});
		await waitFor(() => {
			const chips = getAllByTestId("composer-chip-attachment");
			expect(
				chips.some((chip) => chip.getAttribute("aria-busy") === "true"),
			).toBe(true);
		});

		await fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
		await waitFor(() =>
			expect(
				getByText(
					"Message will send automatically when file processing finishes.",
				),
			).toBeDefined(),
		);

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					id: "job-busy",
					sourceArtifactId: "artifact-busy",
					status: "failed",
					retryable: true,
					cancelable: false,
					error: { code: "max_attempts", message: "gave up" },
				}),
			],
			readiness: [],
		});
		const failed = await waitFor(
			() => {
				const chip = getAllByTestId("composer-chip-attachment").find(
					(candidate) =>
						candidate.textContent?.includes("Could not be read — retry"),
				);
				expect(chip).toBeDefined();
				return chip as HTMLElement;
			},
			{ timeout: 4000 },
		);
		// Nothing is processing now, so the promise is withdrawn with it.
		expect(
			queryByText(
				"Message will send automatically when file processing finishes.",
			),
		).toBeNull();

		const remove = failed.querySelector(
			".composer-chip__remove",
		) as HTMLElement;
		await fireEvent.click(remove);
		await tick();
		expect(sendSpy).not.toHaveBeenCalled();
	});

	// A queued send promises that waiting will finish the job. With a terminal
	// failure in the same turn that is never true, so the composer must not make
	// the promise even while another file is still being read.
	it("promises no automatic send when another attachment has already failed", async () => {
		const sendSpy = vi.fn();
		const dones: Array<(result: UploadDoneResult) => void> = [];
		const { container, getAllByTestId, getByPlaceholderText, queryByText } =
			render(MessageInput, {
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onSend: sendSpy,
				onUploadFiles: (payload: UploadFilesPayload) => {
					dones.push(payload.done);
				},
			});
		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(textarea, {
			target: { value: "Send when ready" },
		});

		await pickFile(container, "failed.pdf");
		completeUpload(dones[0] ?? null, {
			success: true,
			attachment: {
				artifact: artifact({ id: "artifact-failed", name: "failed.pdf" }),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					id: "job-failed",
					sourceArtifactId: "artifact-failed",
					status: "failed",
					retryable: true,
					cancelable: false,
					error: { code: "max_attempts", message: "gave up" },
				}),
			},
		});
		await waitFor(() =>
			expect(getAllByTestId("composer-chip-attachment")[0]).toHaveTextContent(
				"Could not be read — retry",
			),
		);

		await pickFile(container, "scan.pdf");
		completeUpload(dones[1] ?? null, {
			success: true,
			attachment: {
				artifact: artifact({ id: "artifact-busy-2", name: "scan.pdf" }),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					id: "job-busy-2",
					sourceArtifactId: "artifact-busy-2",
					status: "parsing",
				}),
			},
		});
		await waitFor(() => {
			const chips = getAllByTestId("composer-chip-attachment");
			expect(
				chips.some((chip) => chip.getAttribute("aria-busy") === "true"),
			).toBe(true);
		});

		await fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });
		await tick();
		expect(
			queryByText(
				"Message will send automatically when file processing finishes.",
			),
		).toBeNull();
		expect(sendSpy).not.toHaveBeenCalled();
	});

	it("never changes the label on a timer when no job is active", async () => {
		vi.useFakeTimers();
		try {
			const { container, getByTestId, done } = renderComposer();

			await pickFile(container);
			done({
				success: true,
				attachment: {
					artifact: artifact(),
					// An older server that says nothing about extraction. The chip
					// must look exactly as it did before the ledger existed, and no
					// amount of elapsed time may change that.
					promptReady: true,
					promptArtifactId: "normalized-1",
					readinessError: null,
				},
			});
			await tick();

			const before = getByTestId("composer-chip-attachment").textContent;
			await vi.advanceTimersByTimeAsync(30_000);

			expect(getByTestId("composer-chip-attachment").textContent).toBe(before);
			// It asks once — it cannot know there is no job without asking — and
			// then stops for good, because the answer was "nothing here".
			expect(fetchExtractionStatusMock).toHaveBeenCalledTimes(1);
		} finally {
			vi.useRealTimers();
		}
	});

	it("offers Cancel while the job is running and calls the endpoint", async () => {
		cancelExtractionMock.mockResolvedValue(
			extractionJob({ status: "canceled", cancelable: false }),
		);
		const { container, getByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "parsing" }),
			},
		});

		const cancel = await waitFor(() =>
			getByTestId("composer-chip-extraction-cancel"),
		);
		expect(cancel).toHaveAttribute("aria-label", "Stop reading scan.pdf");

		await fireEvent.click(cancel);
		expect(cancelExtractionMock).toHaveBeenCalledWith("artifact-1");

		await waitFor(() => {
			expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
				"Stopped",
			);
		});
	});

	it("offers Retry on a retryable failure and adopts the requeued job", async () => {
		retryExtractionMock.mockResolvedValue(
			extractionJob({ status: "queued", retryable: false }),
		);
		const { container, getByTestId, queryByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					status: "failed",
					retryable: true,
					cancelable: false,
					error: { code: "max_attempts", message: "gave up" },
				}),
			},
		});

		await waitFor(() => {
			expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
				"Could not be read — retry",
			);
		});
		expect(queryByTestId("composer-chip-extraction-cancel")).toBeNull();
		// A terminal failure is no longer busy: the X is back, and hovering
		// the failed chip opens the full localized explanation.
		const failedChip = getByTestId("composer-chip-attachment");
		expect(failedChip).not.toHaveAttribute("aria-busy", "true");
		expect(failedChip.querySelector(".composer-chip__remove")).not.toBeNull();
		await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
		const details = await waitFor(() =>
			getByTestId("composer-chip-failure-details"),
		);
		expect(details).toHaveTextContent(/Gave up after several tries/);
		expect(details).toHaveTextContent(/Use Retry beside the chip/);

		await fireEvent.click(getByTestId("composer-chip-extraction-retry"));
		expect(retryExtractionMock).toHaveBeenCalledWith("artifact-1");

		await waitFor(() => {
			expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
				"Waiting to be read",
			);
		});
	});

	// The X stays the normal removal control on a failed chip, retryable or
	// not: the popover is informational and the Retry button is offered only
	// where pressing it could help.
	it("lets the X remove a chip whose read cannot be retried", async () => {
		const { container, getByTestId, queryByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					status: "failed",
					retryable: false,
					cancelable: false,
					error: { code: "too_large", message: "over the cap" },
				}),
			},
		});

		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		const remove = chip.querySelector(
			".composer-chip__remove",
		) as HTMLElement | null;
		expect(remove).not.toBeNull();
		await fireEvent.click(remove as HTMLElement);
		expect(queryByTestId("composer-chip-attachment")).toBeNull();
	});

	// F21. Retry requeues the job, so the button that was just pressed
	// unmounts and a keyboard user was left on `<body>`, at the top of the
	// page, with no idea where they had been.
	it("fires Retry once per click and moves focus to the chip when it unmounts", async () => {
		let releaseRetry: (job: DocumentExtractionJobDTO) => void = () => {};
		retryExtractionMock.mockImplementation(
			() =>
				new Promise<DocumentExtractionJobDTO>((resolve) => {
					releaseRetry = resolve;
				}),
		);
		const { container, getByTestId, queryByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					status: "failed",
					retryable: true,
					cancelable: false,
					error: { code: "max_attempts", message: "gave up" },
				}),
			},
		});

		const retry = await waitFor(() =>
			getByTestId("composer-chip-extraction-retry"),
		);
		retry.focus();
		await fireEvent.click(retry);
		await waitFor(() => {
			expect(getByTestId("composer-chip-extraction-retry")).toHaveAttribute(
				"aria-busy",
				"true",
			);
		});

		// A second click while the first is still in flight must not fire a
		// second request — each one burns another attempt on the same document.
		await fireEvent.click(getByTestId("composer-chip-extraction-retry"));
		expect(retryExtractionMock).toHaveBeenCalledTimes(1);

		releaseRetry(extractionJob({ status: "queued", retryable: false }));

		await waitFor(() => {
			expect(queryByTestId("composer-chip-extraction-retry")).toBeNull();
		});
		// The requeued job is busy, so the X the old rescue targeted is gone.
		// Focus must still not fall to <body>: the chip itself is the stable
		// focus stop while its control slot holds the spinner.
		const chip = container.querySelector(
			'[data-testid="composer-chip-attachment"]',
		) as HTMLElement | null;
		expect(chip).not.toBeNull();
		expect(chip?.getAttribute("aria-busy")).toBe("true");
		expect(chip?.querySelector(".composer-chip__remove")).toBeNull();
		await waitFor(() => {
			expect(document.activeElement).toBe(chip);
		});
	});

	it("announces a real state change once, not once per poll", async () => {
		const { container, getByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "parsing" }),
			},
		});

		const announcer = await waitFor(() =>
			getByTestId("composer-extraction-announcer"),
		);
		// The state it was drawn in is not a change: the user can see the chip.
		expect(announcer).toHaveTextContent("");

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [extractionJob({ status: "succeeded", cancelable: false })],
			readiness: [],
		});
		await waitFor(
			() => {
				expect(announcer).toHaveTextContent("scan.pdf:");
			},
			{ timeout: 3000 },
		);
	});

	it("names the cause, and offers no Retry, when a retry cannot help", async () => {
		const { container, getByTestId, queryByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					status: "failed",
					retryable: false,
					cancelable: false,
					error: { code: "too_large", message: "over the cap" },
				}),
			},
		});

		await waitFor(() => {
			expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
				"Too large to read",
			);
		});
		expect(queryByTestId("composer-chip-extraction-retry")).toBeNull();
		// The popover carries the full explanation — including why the file is
		// beyond help, which the short chip clause has no room for.
		await fireEvent.mouseEnter(getByTestId("composer-chip-failure-anchor"));
		const details = await waitFor(() =>
			getByTestId("composer-chip-failure-details"),
		);
		expect(details).toHaveTextContent(
			/This file could not be read: Too large to read/,
		);
		expect(details).toHaveTextContent(
			/Remove it, or upload a version that can be read/,
		);
	});

	it("says a failed retry failed without rewriting the chip", async () => {
		retryExtractionMock.mockRejectedValue(new Error("offline"));
		const { container, getByTestId, done } = renderComposer();

		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({
					status: "failed",
					retryable: true,
					cancelable: false,
					error: { code: "max_attempts", message: "gave up" },
				}),
			},
		});

		await fireEvent.click(
			await waitFor(() => getByTestId("composer-chip-extraction-retry")),
		);

		await waitFor(() => {
			expect(getByTestId("extraction-action-error")).toHaveTextContent(
				"scan.pdf could not be sent for reading again.",
			);
		});
		// The chip still reflects the last state the SERVER reported.
		expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
			"Could not be read — retry",
		);
	});

	it("treats a pending extraction as 'not yet', not as a failure", async () => {
		const {
			container,
			getByPlaceholderText,
			getByLabelText,
			getByTestId,
			queryByTestId,
			queryByText,
			done,
		} = renderComposer();

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Summarise this" },
		});
		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				// The upload route's own readiness verdict, which for a document
				// that is still being read is "no" — and used to be shown in red
				// under the composer as a permanent failure.
				promptReady: false,
				promptArtifactId: null,
				readinessError: "This file could not be prepared for chat.",
				extraction: extractionJob({ status: "parsing" }),
			},
		});

		const chip = await waitFor(() => getByTestId("composer-chip-attachment"));
		expect(chip).toHaveTextContent("Reading…");
		expect(chip).toHaveAttribute("aria-busy", "true");
		expect(getByLabelText("Send message")).toBeDisabled();
		// The gray "Extracting document text…" hint is gone; the chip's spinner
		// is the whole story until the ledger reaches a terminal state.
		expect(queryByTestId("send-disabled-hint")).toBeNull();
		expect(
			queryByText("scan.pdf: This file could not be prepared for chat."),
		).toBeNull();
		expect(queryByTestId("composer-chip-failure-details")).toBeNull();
	});

	it("stops holding Send once the job reaches a terminal status", async () => {
		const {
			container,
			getByPlaceholderText,
			getByLabelText,
			getByTestId,
			done,
		} = renderComposer();

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Summarise this" },
		});
		await pickFile(container);
		done({
			success: true,
			attachment: {
				artifact: artifact(),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "parsing" }),
			},
		});

		const sendButton = getByLabelText("Send message") as HTMLButtonElement;
		await waitFor(() => expect(sendButton.disabled).toBe(true));

		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [
				extractionJob({
					status: "succeeded",
					cancelable: false,
					normalizedArtifactId: "normalized-1",
				}),
			],
			readiness: [],
		});

		await waitFor(() => expect(sendButton.disabled).toBe(false), {
			timeout: 4000,
		});
		const settled = getByTestId("composer-chip-attachment");
		expect(settled).not.toHaveAttribute("aria-busy", "true");
		expect(settled.querySelector(".composer-chip__remove")).not.toBeNull();
	});

	it("re-hydrates the chip from a draft restored mid-extraction", async () => {
		// Reload the page while a PDF is being read. Before this the restored
		// chip came back solid and ordinary — no "Reading…", no dashed edge, no
		// Stop — with the server's English readiness sentence in red beneath it,
		// until the first poll landed a second later.
		const { getByTestId, queryByText } = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: vi.fn(),
			draftVersion: 1,
			draftText: "Summarise this",
			draftAttachments: [
				{
					artifact: artifact(),
					promptReady: false,
					promptArtifactId: null,
					readinessError:
						"This file is still being prepared for chat. Wait a moment and send it again.",
					extraction: extractionJob({ status: "parsing" }),
				},
			],
		});

		await waitFor(() => {
			expect(getByTestId("composer-chip-attachment")).toHaveTextContent(
				"Reading…",
			);
		});
		expect(getByTestId("composer-chip-attachment")).toHaveAttribute(
			"aria-busy",
			"true",
		);
		expect(
			getByTestId("composer-chip-attachment").querySelector(
				".composer-chip__remove",
			),
		).toBeNull();
		expect(queryByText(/still being prepared for chat/i)).toBeNull();
	});

	it("keeps the upload state while a dropped second batch is in flight", async () => {
		// The file picker is closed while an upload runs (`canAttach` goes
		// false); the page's DROP handler is not — it checks read-only and
		// sending only, and calls the composer's registered upload function
		// directly. A second batch used to ASSIGN the pending counter rather than
		// add to it, so the first batch's callbacks drove it to zero, cleared
		// "Uploading…" and opened the send gate while the second batch was still
		// uploading.
		let uploadFn: ((files: FileList | null) => Promise<void>) | null = null;
		const dones: Array<(result: UploadDoneResult) => void> = [];
		const { getByTestId, queryByTestId, getByPlaceholderText } = render(
			MessageInput,
			{
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onUploadReady: (fn: (files: FileList | null) => Promise<void>) => {
					uploadFn = fn;
				},
				onUploadFiles: (payload: UploadFilesPayload) => {
					dones.push(payload.done);
				},
			},
		);

		// The hint only renders once there is a message to send.
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Summarise these" },
		});

		const drop = (name: string) =>
			(uploadFn as unknown as (files: FileList) => Promise<void>)([
				new File(["x"], name, { type: "application/pdf" }),
			] as unknown as FileList);

		await drop("first.pdf");
		await drop("second.pdf");
		await waitFor(() => expect(dones).toHaveLength(2));

		// The first upload lands; the second has not.
		dones[0]?.({
			success: true,
			attachment: {
				artifact: artifact({ id: "artifact-1", name: "first.pdf" }),
				promptReady: false,
				promptArtifactId: null,
				readinessError: null,
				extraction: extractionJob({ status: "queued" }),
			},
		});

		await waitFor(() =>
			expect(getByTestId("composer-chip-attachment")).toBeTruthy(),
		);
		// The second file’s optimistic chip is still up...
		expect(queryByTestId("composer-chip-upload")).toBeTruthy();
		// ...and the composer still knows it is uploading, which is what the
		// counter is for. With the assignment bug the counter reached zero here
		// and the hint switched to "preparing" — the wording for a file that has
		// finished uploading — while the second file was still on the wire.
		expect(getByTestId("send-disabled-hint")).toHaveTextContent(
			"Uploading file...",
		);
	});

	it("drops the optimistic chip when the upload fails", async () => {
		const { container, queryByTestId, done } = renderComposer();

		await pickFile(container);
		done({ success: false, fileName: "scan.pdf", error: "Upload failed" });

		await waitFor(() => {
			expect(queryByTestId("composer-chip-upload")).toBeNull();
		});
	});

	// The gray "Extracting document text… ~10s" line was the composer's only
	// consumer of this key. Removing the line without the key would leave a
	// dead translation behind in both dictionaries; removing the key is what
	// makes a re-introduction of the hint print its own key in the UI.
	it("has dropped the extracting-document hint key from both locales", async () => {
		const chatDict = (await import("$lib/i18n/chat")).default;
		expect(chatDict.en).not.toHaveProperty("chat.extractingDocument");
		expect(chatDict.hu).not.toHaveProperty("chat.extractingDocument");
	});

	// The failure details are informational and animated only slightly. The
	// reduced-motion rule is what keeps "slight" from becoming "none at all"
	// for a user who asked for less movement: the box still appears, it just
	// does not fade or rise.
	it("stops the failure details animation under reduced motion", () => {
		const source = readFileSync(
			`${process.cwd()}/src/lib/components/chat/ComposerChipFailureDetails.svelte`,
			"utf-8",
		);
		expect(source).toContain("@keyframes");
		expect(source).toContain("prefers-reduced-motion: reduce");
	});
});

// Paste-to-attach (phase5-6 spec §3.6). The composer's first paste handler,
// so most of what this block asserts is what it does NOT do: every text paste
// in the product now passes through here, and one that is not an attachment
// must reach the browser untouched.
describe("MessageInput paste-to-attach", () => {
	/**
	 * A real event rather than `fireEvent.paste`'s synthetic one, so
	 * `defaultPrevented` can be read back — "did this swallow the paste?" is
	 * the most important assertion in this block and it is invisible from the
	 * component's props.
	 */
	function paste(
		target: HTMLElement,
		clipboard: { types: string[]; files?: File[] },
	): Event {
		const event = new Event("paste", { bubbles: true, cancelable: true });
		Object.defineProperty(event, "clipboardData", {
			value: { types: clipboard.types, files: clipboard.files ?? [] },
		});
		target.dispatchEvent(event);
		return event;
	}

	function screenshot(name = "image.png"): File {
		return new File(["png bytes"], name, { type: "image/png" });
	}

	function renderComposer(props: Record<string, unknown> = {}) {
		const uploadFilesHandler = vi.fn((_payload: UploadFilesPayload) => {});
		const rendered = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onUploadFiles: uploadFilesHandler,
			...props,
		});
		return {
			...rendered,
			uploadFilesHandler,
			textarea: rendered.container.querySelector(
				"textarea",
			) as HTMLTextAreaElement,
		};
	}

	function pastedFiles(handler: ReturnType<typeof vi.fn>): File[] {
		const payload = handler.mock.calls[0]?.[0] as UploadFilesPayload;
		return payload.files;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		resetMaxFileUploadSize();
		resetDisabledFileTypeIds();
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		fetchExtractionStatusMock.mockResolvedValue({
			jobs: [],
			readiness: [],
		});
	});

	afterEach(() => {
		resetDisabledFileTypeIds();
	});

	it("attaches a screenshot, which carries files and no text", async () => {
		const { textarea, uploadFilesHandler } = renderComposer();

		const event = paste(textarea, {
			types: ["Files", "image/png"],
			files: [screenshot()],
		});

		await waitFor(() => expect(uploadFilesHandler).toHaveBeenCalledTimes(1));
		expect(event.defaultPrevented).toBe(true);
		const files = pastedFiles(uploadFilesHandler);
		expect(files).toHaveLength(1);
		// The browser's placeholder name is replaced with a generated one
		// carrying the registry's canonical extension for the MIME.
		expect(files[0].name).toMatch(/^pasted-\d{8}-\d{6}\.png$/);
	});

	it("leaves a plain text paste to the browser", async () => {
		const { textarea, uploadFilesHandler } = renderComposer();

		const event = paste(textarea, { types: ["text/plain"] });

		await tick();
		expect(uploadFilesHandler).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	// The case the conservative rule exists for. Copying a range from Excel, a
	// paragraph from Word or a figure from a web page puts an image on the
	// clipboard BESIDE the text; attaching those would make the composer
	// unusable for the everyday paste.
	it("leaves a Word/Excel paste alone although it carries an image", async () => {
		const { textarea, uploadFilesHandler } = renderComposer();

		const event = paste(textarea, {
			types: ["text/plain", "text/html", "Files"],
			files: [screenshot()],
		});

		await tick();
		expect(uploadFilesHandler).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	it("attaches every file of a multi-file paste, in order", async () => {
		const { textarea, uploadFilesHandler } = renderComposer();

		paste(textarea, {
			types: ["Files"],
			files: [
				new File(["a"], "notes.md", { type: "text/markdown" }),
				new File(["b"], "budget.xlsx", { type: "application/vnd.ms-excel" }),
			],
		});

		await waitFor(() => expect(uploadFilesHandler).toHaveBeenCalledTimes(1));
		expect(pastedFiles(uploadFilesHandler).map((file) => file.name)).toEqual([
			"notes.md",
			"budget.xlsx",
		]);
	});

	it("speaks the attach in the live region", async () => {
		const { textarea, getByTestId } = renderComposer();

		paste(textarea, { types: ["Files"], files: [screenshot("chart.png")] });

		await waitFor(() =>
			expect(getByTestId("composer-attachment-announcer")).toHaveTextContent(
				"chart.png attached from the clipboard.",
			),
		);
	});

	it("counts a multi-file paste as one announcement", async () => {
		const { textarea, getByTestId } = renderComposer();

		paste(textarea, {
			types: ["Files"],
			files: [screenshot("a.png"), screenshot("b.png")],
		});

		await waitFor(() =>
			expect(getByTestId("composer-attachment-announcer")).toHaveTextContent(
				"2 files attached from the clipboard.",
			),
		);
	});

	it("shows the refusal for a file the server would refuse", async () => {
		const { textarea, uploadFilesHandler, findByText } = renderComposer();

		const event = paste(textarea, {
			types: ["Files"],
			files: [new File(["mp4"], "clip.mp4", { type: "video/mp4" })],
		});

		expect(
			await findByText(/Audio and video files can't be read yet/i),
		).toBeDefined();
		expect(uploadFilesHandler).not.toHaveBeenCalled();
		// Nothing was attached, so nothing was swallowed either.
		expect(event.defaultPrevented).toBe(false);
	});

	it("attaches the good files of a mixed paste and names the refusal", async () => {
		const { textarea, uploadFilesHandler, findByText } = renderComposer();

		paste(textarea, {
			types: ["Files"],
			files: [
				new File(["pdf"], "report.pdf", { type: "application/pdf" }),
				new File(["zip"], "archive.zip", { type: "application/zip" }),
			],
		});

		await waitFor(() => expect(uploadFilesHandler).toHaveBeenCalledTimes(1));
		expect(pastedFiles(uploadFilesHandler).map((file) => file.name)).toEqual([
			"report.pdf",
		]);
		expect(
			await findByText(/Unpack it and upload the files inside/i),
		).toBeDefined();
	});

	// The MinerU-4 gate (spec D6) reaches a paste through the same store both
	// accept strings read.
	it("refuses a gated format once the gate closes", async () => {
		const { textarea, uploadFilesHandler, container } = renderComposer();
		const epub = () =>
			new File(["epub"], "novel.epub", { type: "application/epub+zip" });

		paste(textarea, { types: ["Files"], files: [epub()] });
		await waitFor(() => expect(uploadFilesHandler).toHaveBeenCalledTimes(1));

		setDisabledFileTypeIds(["epub"]);
		await tick();

		paste(textarea, { types: ["Files"], files: [epub()] });
		await tick();
		// Still one call: the second paste was refused, not attached.
		expect(uploadFilesHandler).toHaveBeenCalledTimes(1);

		// ...and the picker stopped offering it at the same moment.
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		expect(fileInput.getAttribute("accept")?.split(",")).not.toContain(".epub");
	});

	it("publishes the gated accept string on the file input", async () => {
		const { container } = renderComposer();
		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;

		// Open gate: byte-identical to the ungated string, so no surface moved.
		expect(fileInput.getAttribute("accept")).toBe(getAcceptAttribute("chat"));

		setDisabledFileTypeIds(["rtf", "odt", "ods", "odp", "epub"]);
		await tick();

		const offered = fileInput.getAttribute("accept")?.split(",") ?? [];
		expect(offered).not.toContain(".rtf");
		expect(offered).not.toContain(".epub");
		// HTML is gated too but declares a fallback route, so it never leaves.
		expect(offered).toContain(".html");
		expect(offered).toContain(".pdf");
	});

	it("does nothing when the composer is disabled", async () => {
		const { textarea, uploadFilesHandler } = renderComposer({ disabled: true });

		const event = paste(textarea, { types: ["Files"], files: [screenshot()] });

		await tick();
		expect(uploadFilesHandler).not.toHaveBeenCalled();
		// A disabled composer still must not swallow the event.
		expect(event.defaultPrevented).toBe(false);
	});

	it("does nothing when attachments are switched off", async () => {
		const { textarea, uploadFilesHandler } = renderComposer({
			attachmentsEnabled: false,
		});

		const event = paste(textarea, { types: ["Files"], files: [screenshot()] });

		await tick();
		expect(uploadFilesHandler).not.toHaveBeenCalled();
		expect(event.defaultPrevented).toBe(false);
	});

	// The batch counter Phase 3 fixed: the file picker closes while an upload
	// is in flight, but a paste does not, so the second batch must ADD to the
	// count rather than replace it.
	it("counts a paste made while an upload is already in flight", async () => {
		const dones: ((result: UploadDoneResult) => void)[] = [];
		const { container, getByPlaceholderText, getByTestId } = render(
			MessageInput,
			{
				conversationId: "conv-1",
				attachmentsEnabled: true,
				onUploadFiles: (payload: UploadFilesPayload) => {
					dones.push(payload.done);
				},
			},
		);
		const textarea = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(textarea, { target: { value: "Summarise these" } });

		const fileInput = container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "scan.pdf", { type: "application/pdf" })],
			},
		});
		await waitFor(() => expect(dones).toHaveLength(1));

		paste(textarea, { types: ["Files"], files: [screenshot("shot.png")] });
		await waitFor(() => expect(dones).toHaveLength(2));

		// The picked file lands; the pasted one has not.
		dones[0]?.({
			success: false,
			fileName: "scan.pdf",
			error: "Upload failed",
		});
		await tick();

		// The composer still knows it is uploading. With an assignment rather
		// than an increment the counter would have hit zero here and opened the
		// send gate while the pasted screenshot was still on the wire.
		expect(getByTestId("send-disabled-hint")).toHaveTextContent(
			"Uploading file...",
		);
	});

	it("attaches a paste on a phone viewport too", async () => {
		const original = Object.getOwnPropertyDescriptor(window, "innerWidth");
		Object.defineProperty(window, "innerWidth", {
			configurable: true,
			value: 390,
		});
		try {
			const { textarea, uploadFilesHandler } = renderComposer();
			paste(textarea, { types: ["Files"], files: [screenshot()] });
			await waitFor(() => expect(uploadFilesHandler).toHaveBeenCalledTimes(1));
		} finally {
			if (original) Object.defineProperty(window, "innerWidth", original);
		}
	});

	it("counts a Document passage toward the message limit", async () => {
		const { getByTestId, getByRole } = renderComposer({ maxLength: 30 });
		requestComposerQuote("conv-1", {
			kind: "passage",
			text: "The complete passage cannot fit within the message limit.",
			title: "Notes",
		});
		await waitFor(() =>
			expect(getByTestId("over-length-counter")).toBeVisible(),
		);
		expect(getByTestId("send-button")).toBeDisabled();
		await fireEvent.click(
			getByRole("button", { name: "Remove the quoted passage" }),
		);
		expect(screen.queryByTestId("over-length-counter")).toBeNull();
	});

	it("leaves the quote chips alone", async () => {
		const { textarea, getByTestId, queryByTestId } = renderComposer();

		requestComposerQuote("conv-1", {
			kind: "outline",
			text: "A quoted section of the document.",
		});
		await waitFor(() =>
			expect(getByTestId("composer-chip-quote")).toBeDefined(),
		);

		paste(textarea, { types: ["Files"], files: [screenshot()] });
		await tick();

		// A paste attaches files; it neither adds nor removes a quote, and the
		// words in the textarea stay the user's own.
		expect(queryByTestId("composer-chip-quote")).toBeTruthy();
		expect(textarea.value).toBe("");
	});
});

// Plan 2b T5 — pictures in the composer: one numbering for uploaded photos and
// card pictures (Attach), in the order they were added, and no words about a
// limit (the cap is the server's, for one picture request).
describe("MessageInput pictures (numbers and Attach)", () => {
	function upload(name: string, mimeType: string, id: string) {
		return {
			success: true as const,
			attachment: {
				artifact: {
					id,
					type: "source_document",
					retrievalClass: "durable",
					name,
					mimeType,
					sizeBytes: 128,
					conversationId: "conv-1",
					summary: null,
					createdAt: Date.now(),
					updatedAt: Date.now(),
				} as PendingAttachment["artifact"],
				promptReady: true,
				promptArtifactId: id,
				readinessError: null,
			},
		};
	}

	function renderComposer(props: Record<string, unknown> = {}) {
		let doneCallback: ((result: UploadDoneResult) => void) | null = null;
		const onSend = vi.fn();
		const rendered = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onSend,
			onUploadFiles: (payload: UploadFilesPayload) => {
				doneCallback = payload.done;
			},
			...props,
		});
		const textarea = rendered.container.querySelector(
			"textarea",
		) as HTMLTextAreaElement;
		async function attach(name: string, mimeType: string, id: string) {
			const fileInput = rendered.container.querySelector(
				'input[type="file"]',
			) as HTMLInputElement;
			await fireEvent.change(fileInput, {
				target: { files: [new File(["x"], name, { type: mimeType })] },
			});
			completeUpload(doneCallback, upload(name, mimeType, id));
			await tick();
		}
		return { ...rendered, onSend, textarea, attach };
	}

	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		fetchExtractionStatusMock.mockResolvedValue({ jobs: [], readiness: [] });
	});

	it("numbers a photo 1 and a card picture 2, and gives the PDF no number", async () => {
		const view = renderComposer();
		await view.attach("rug.jpg", "image/jpeg", "photo-1");
		await view.attach("notes.pdf", "application/pdf", "pdf-1");
		await view.rerender({
			pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
		});

		const chips = view.getAllByTestId("composer-chip-attachment");
		expect(
			within(chips[0]).getByTestId("composer-chip-number"),
		).toHaveTextContent("1");
		expect(within(chips[1]).queryByTestId("composer-chip-number")).toBeNull();
		const ref = view.getByTestId("composer-chip-picture");
		expect(within(ref).getByTestId("composer-chip-number")).toHaveTextContent(
			"2",
		);
		expect(view.getByLabelText("Picture 2: Red rug")).toBeTruthy();
		expect(view.getByLabelText("Picture 1: rug.jpg")).toBeTruthy();
	});

	it("tells two versions of one picture apart by when the older was made", async () => {
		const today = new Date();
		today.setHours(9, 5, 0, 0);
		const view = renderComposer({
			pictureRefs: [
				{
					imageFileId: "f2",
					name: "Sunset gradient",
					at: today.getTime() + 60_000,
				},
				{ imageFileId: "f1", name: "Sunset gradient", at: today.getTime() },
			],
		});
		const labels = view
			.getAllByTestId("composer-chip-picture")
			.map((chip) => chip.textContent ?? "");
		expect(
			labels.some((text) => text.includes("Sunset gradient · today")),
		).toBe(true);
		expect(
			labels.filter((text) => text.includes("Sunset gradient")),
		).toHaveLength(2);
	});

	it("names a numbered chip in Hungarian", async () => {
		uiLanguage.set("hu");
		const view = renderComposer({
			pictureRefs: [{ imageFileId: "f1", name: "Piros szonyeg" }],
		});
		expect(view.getByLabelText("1. kép: Piros szonyeg")).toBeTruthy();
		expect(view.getByLabelText("Piros szonyeg eltávolítása")).toBeTruthy();
	});

	it("moves the card picture up to 1 when the photo is removed", async () => {
		const view = renderComposer();
		await view.attach("rug.jpg", "image/jpeg", "photo-1");
		await view.rerender({
			pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
		});
		await fireEvent.click(view.getByLabelText("Remove rug.jpg"));
		await waitFor(() => {
			const ref = view.getByTestId("composer-chip-picture");
			expect(within(ref).getByTestId("composer-chip-number")).toHaveTextContent(
				"1",
			);
		});
	});

	it("draws a card picture added before a photo in front of it, so 1 comes first", async () => {
		const view = renderComposer({
			pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
		});
		await view.attach("rug.jpg", "image/jpeg", "photo-1");
		const numbers = view
			.getAllByTestId("composer-chip-number")
			.map((node) => node.textContent);
		expect(numbers).toEqual(["1", "2"]);
	});

	it("numbers nine pictures 1 to 9, keeps Send open and says nothing about a limit", async () => {
		const view = renderComposer();
		for (let index = 0; index < 8; index += 1) {
			await view.attach(`p${index}.jpg`, "image/jpeg", `photo-${index}`);
		}
		await view.rerender({
			pictureRefs: [{ imageFileId: "f9", name: "Ninth" }],
		});
		await fireEvent.input(view.textarea, { target: { value: "Make it red" } });
		const numbers = view
			.getAllByTestId("composer-chip-number")
			.map((node) => node.textContent);
		expect(numbers).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9"]);
		const send = view.getByTestId("send-button") as HTMLButtonElement;
		expect(send.disabled).toBe(false);
		expect(view.container.textContent ?? "").not.toMatch(
			/limit|at most|too many/i,
		);
	});

	it("sends pictureRefs under their numbers and the numbered pictures for the bubble", async () => {
		const view = renderComposer();
		await view.attach("rug.jpg", "image/jpeg", "photo-1");
		await view.rerender({
			pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
		});
		await fireEvent.input(view.textarea, { target: { value: "Blend them" } });
		await fireEvent.click(view.getByTestId("send-button"));
		await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
		const payload = view.onSend.mock.calls[0][0];
		expect(payload.pictureRefs).toEqual([{ imageFileId: "f1", number: 2 }]);
		expect(payload.pictures).toEqual({
			refs: [{ imageFileId: "f1", number: 2, name: "Red rug" }],
			uploads: [{ artifactId: "photo-1", number: 1 }],
			open: null,
			marks: null,
		});
	});

	// Task 17 (rehearsal): two uploaded photos and no card picture went with no
	// numbers, so the sent bubble drew "living-room.jpg · 5 tok" where the
	// composer had shown "1 living-room.jpg". The numbers ride with uploads too.
	it("sends the numbered uploads for the bubble when there is no card picture", async () => {
		const view = renderComposer();
		await view.attach("room.jpg", "image/jpeg", "photo-1");
		await view.attach("sofa.jpg", "image/jpeg", "photo-2");
		await fireEvent.input(view.textarea, {
			target: { value: "Put the sofa in the room" },
		});
		await fireEvent.click(view.getByTestId("send-button"));
		await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
		const payload = view.onSend.mock.calls[0][0];
		expect(payload.pictureRefs).toBeUndefined();
		expect(payload.pictures).toEqual({
			refs: [],
			uploads: [
				{ artifactId: "photo-1", number: 1 },
				{ artifactId: "photo-2", number: 2 },
			],
			open: null,
			marks: null,
		});
	});

	it("hands a removed card picture back to the page", async () => {
		const onRemovePictureRef = vi.fn();
		const view = renderComposer({
			pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
			onRemovePictureRef,
		});
		await fireEvent.click(view.getByLabelText("Remove Red rug"));
		expect(onRemovePictureRef).toHaveBeenCalledWith("f1");
	});

	it("focuses the box when the page asks (a picture was attached)", async () => {
		const view = renderComposer();
		view.textarea.blur();
		await view.rerender({ focusRequest: 1 });
		await waitFor(() => expect(document.activeElement).toBe(view.textarea));
	});

	it("keeps Send open for a card picture with the words typed, and lets one send with only a card picture and words", async () => {
		const view = renderComposer({
			pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
		});
		await fireEvent.input(view.textarea, { target: { value: "Make it blue" } });
		await fireEvent.click(view.getByTestId("send-button"));
		await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
		expect(view.onSend.mock.calls[0][0].pictureRefs).toEqual([
			{ imageFileId: "f1", number: 1 },
		]);
	});

	// Fix round 1 (I1): a turn put back in the composer keeps the numbers the
	// person's own text names ("put 2 into 1"), whichever was added first.
	for (const order of [
		["ref:f1", "upload:photo-1"],
		["upload:photo-1", "ref:f1"],
	]) {
		it(`restores a draft's pictures in the saved order ${order.join(" then ")}`, async () => {
			const view = renderComposer({
				draftVersion: 1,
				draftText: "put 2 into 1",
				draftAttachments: [
					upload("rug.jpg", "image/jpeg", "photo-1").attachment,
				],
				draftPictureOrder: order,
				pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
			});
			await waitFor(() =>
				expect(view.getAllByTestId("composer-chip-number")).toHaveLength(2),
			);
			const refNumber = Number(
				within(view.getByTestId("composer-chip-picture")).getByTestId(
					"composer-chip-number",
				).textContent,
			);
			expect(refNumber).toBe(order[0] === "ref:f1" ? 1 : 2);
			await fireEvent.input(view.textarea, {
				target: { value: "put 2 into 1" },
			});
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
			expect(view.onSend.mock.calls[0][0].pictureRefs).toEqual([
				{ imageFileId: "f1", number: refNumber },
			]);
		});
	}

	describe("marks (T6)", () => {
		const marks = [
			{ letter: "A" as const, x: 0.1, y: 0.1, w: 0.4, h: 0.5 },
			{ letter: "B" as const, x: 0.55, y: 0.2, w: 0.4, h: 0.7 },
		];
		const imageMarks = {
			imageFileId: "open-file",
			marks,
			artifactId: "img-1",
			name: "Cosy room",
			version: 4,
		};

		it("shows one chip for the marks, with the picture's thumbnail and the next number", async () => {
			const view = renderComposer({
				pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
				imageMarks,
			});
			const chips = view.getAllByTestId("composer-chip-marks");
			expect(chips).toHaveLength(1);
			expect(chips[0]).toHaveTextContent("Marks A, B");
			expect(within(chips[0]).queryByTestId("composer-chip-number")).toBeNull();
			const thumb = chips[0].querySelector("img");
			expect(thumb?.getAttribute("src")).toBe(
				"/api/images/files/open-file?variant=thumb&conversationId=conv-1",
			);
		});

		it("names the chip in Hungarian", () => {
			uiLanguage.set("hu");
			const view = renderComposer({ imageMarks });
			expect(view.getByTestId("composer-chip-marks")).toHaveTextContent(
				"A, B jelölés",
			);
			expect(view.getByLabelText("Jelölések törlése")).toBeTruthy();
		});

		it("hands the page the chip's x", async () => {
			const onClearMarks = vi.fn();
			const view = renderComposer({ imageMarks, onClearMarks });
			await fireEvent.click(view.getByLabelText("Remove the marks"));
			expect(onClearMarks).toHaveBeenCalledTimes(1);
		});

		it("sends the marks in fractions, adding the marked picture as a ref under its number (F14)", async () => {
			const view = renderComposer({
				pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
				imageMarks,
			});
			await fireEvent.input(view.textarea, {
				target: { value: "Move A to B" },
			});
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
			const payload = view.onSend.mock.calls[0][0];
			expect(payload.imageMarks).toEqual({ imageFileId: "open-file", marks });
			expect(payload.pictureRefs).toEqual([
				{ imageFileId: "f1", number: 1 },
				{ imageFileId: "open-file", number: 2 },
			]);
			expect(payload.pictures.refs).toEqual([
				{ imageFileId: "f1", number: 1, name: "Red rug" },
				{ imageFileId: "open-file", number: 2, name: "Cosy room" },
			]);
			expect(payload.markedPicture).toEqual({
				artifactId: "img-1",
				name: "Cosy room",
				addedRef: true,
				version: 4,
			});
		});

		it("sends a marked photo of an earlier message as a picture of this one", async () => {
			const view = renderComposer({
				pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
				imageMarks: {
					uploadArtifactId: "old-photo",
					marks,
					artifactId: "old-photo",
					name: "room.png",
					version: null,
				},
			});
			expect(
				view.getByTestId("composer-chip-marks").querySelector("img"),
			).toHaveAttribute("src", "/api/knowledge/old-photo/preview");

			await fireEvent.input(view.textarea, { target: { value: "Fix A" } });
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
			const payload = view.onSend.mock.calls[0][0];
			expect(payload.attachmentIds).toEqual(["old-photo"]);
			// The bubble draws it and a regenerate resends it from this list.
			expect(payload.attachments).toEqual([
				expect.objectContaining({ id: "old-photo", name: "room.png" }),
			]);
			expect(payload.pictures.uploads).toEqual([
				{ artifactId: "old-photo", number: 2 },
			]);
		});

		it("adds no second ref when the marked picture is attached already", async () => {
			const view = renderComposer({
				pictureRefs: [{ imageFileId: "open-file", name: "Cosy room" }],
				imageMarks,
			});
			await fireEvent.input(view.textarea, { target: { value: "Move A" } });
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
			const payload = view.onSend.mock.calls[0][0];
			expect(payload.pictureRefs).toEqual([
				{ imageFileId: "open-file", number: 1 },
			]);
			expect(payload.markedPicture.addedRef).toBe(false);
		});

		it("sends no marks without the chip", async () => {
			const view = renderComposer();
			await fireEvent.input(view.textarea, { target: { value: "Hello" } });
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
			const payload = view.onSend.mock.calls[0][0];
			expect(payload.imageMarks).toBeUndefined();
			expect(payload.markedPicture).toBeUndefined();
		});
	});
});

describe("MessageInput editing a sent message", () => {
	function renderComposer(props: Record<string, unknown> = {}) {
		const onSend = vi.fn();
		const onDraftChange = vi.fn();
		const onEditSubmit = vi.fn();
		const onEditCancel = vi.fn();
		const rendered = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onSend,
			onDraftChange,
			onEditSubmit,
			onEditCancel,
			...props,
		});
		return {
			...rendered,
			onSend,
			onDraftChange,
			onEditSubmit,
			onEditCancel,
			textarea: rendered.container.querySelector(
				"textarea",
			) as HTMLTextAreaElement,
		};
	}

	const sentMessage = { text: "Plan a weekend by the lake.", laterReplies: 0 };

	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		resetMaxFileUploadSize();
		resetDisabledFileTypeIds();
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		fetchExtractionStatusMock.mockResolvedValue({ jobs: [], readiness: [] });
	});

	it("shows the message's text, puts the caret at its end and shows the strip", async () => {
		const view = renderComposer();

		await view.rerender({ editing: sentMessage });

		await waitFor(() => {
			expect(view.textarea.value).toBe("Plan a weekend by the lake.");
		});
		await waitFor(() => {
			expect(document.activeElement).toBe(view.textarea);
			expect(view.textarea.selectionStart).toBe(sentMessage.text.length);
			expect(view.textarea.selectionEnd).toBe(sentMessage.text.length);
		});
		const strip = view.getByTestId("composer-edit-strip");
		expect(within(strip).getByText("Edit message")).toBeInTheDocument();
		expect(
			within(strip).getByRole("button", { name: "Cancel" }),
		).toBeInTheDocument();
	});

	it("keeps the draft aside and gives it back after a cancel", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, {
			target: { value: "a half-written thought" },
		});
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		await fireEvent.click(view.getByTestId("composer-edit-cancel"));
		expect(view.onEditCancel).toHaveBeenCalledTimes(1);
		// The page answers a cancel by clearing `editing`.
		await view.rerender({ editing: null });

		await waitFor(() => {
			expect(view.textarea.value).toBe("a half-written thought");
		});
		expect(view.queryByTestId("composer-edit-strip")).not.toBeInTheDocument();
	});

	it("gives the draft back after a submit too, and sends nothing as a new message", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "my draft" } });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		await fireEvent.input(view.textarea, {
			target: { value: "  Plan a weekend by the sea.  " },
		});

		await fireEvent.click(view.getByTestId("send-button"));

		expect(view.onEditSubmit).toHaveBeenCalledTimes(1);
		expect(view.onEditSubmit).toHaveBeenCalledWith(
			"Plan a weekend by the sea.",
		);
		expect(view.onSend).not.toHaveBeenCalled();
		await view.rerender({ editing: null });
		await waitFor(() => expect(view.textarea.value).toBe("my draft"));
	});

	it("emits no draft while editing, and says what is on screen once it ends", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "my draft" } });
		await waitFor(() => expect(view.onDraftChange).toHaveBeenCalled());
		view.onDraftChange.mockClear();

		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		await fireEvent.input(view.textarea, { target: { value: "edited words" } });
		await fireEvent.keyDown(view.textarea, { key: "a" });
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.onDraftChange).not.toHaveBeenCalled();

		await view.rerender({ editing: null });
		await waitFor(() => {
			expect(view.onDraftChange).toHaveBeenCalledWith(
				expect.objectContaining({ draftText: "my draft" }),
			);
		});
		for (const call of view.onDraftChange.mock.calls) {
			expect(call[0].draftText).not.toContain("edited words");
			expect(call[0].draftText).not.toContain("Plan a weekend");
		}
	});

	it("cancels on Esc and sends on Cmd+Enter, and Enter alone is a new line", async () => {
		const view = renderComposer();
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		await fireEvent.keyDown(view.textarea, { key: "Enter" });
		expect(view.onEditSubmit).not.toHaveBeenCalled();

		await fireEvent.input(view.textarea, {
			target: { value: "Plan it again" },
		});
		await fireEvent.keyDown(view.textarea, { key: "Enter", metaKey: true });
		expect(view.onEditSubmit).toHaveBeenCalledWith("Plan it again");

		await fireEvent.keyDown(view.textarea, { key: "Escape" });
		expect(view.onEditCancel).toHaveBeenCalledTimes(1);
	});

	it("turns send off for an empty edit, and treats an unchanged one as a cancel", async () => {
		const view = renderComposer();
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		await fireEvent.input(view.textarea, { target: { value: "   " } });
		expect(view.getByTestId("send-button")).toBeDisabled();
		await fireEvent.keyDown(view.textarea, { key: "Enter", metaKey: true });
		expect(view.onEditSubmit).not.toHaveBeenCalled();
		expect(view.onEditCancel).not.toHaveBeenCalled();

		await fireEvent.input(view.textarea, {
			target: { value: "Plan a weekend by the lake." },
		});
		expect(view.getByTestId("send-button")).toBeEnabled();
		await fireEvent.click(view.getByTestId("send-button"));
		expect(view.onEditSubmit).not.toHaveBeenCalled();
		expect(view.onEditCancel).toHaveBeenCalledTimes(1);
	});

	it("offers no command tray while editing", async () => {
		const view = renderComposer({ composerCommandRegistryEnabled: true });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		await fireEvent.input(view.textarea, { target: { value: "/" } });
		view.textarea.setSelectionRange(1, 1);
		await fireEvent.keyUp(view.textarea, { key: "/" });

		expect(view.queryByRole("listbox")).not.toBeInTheDocument();
	});

	it("hides the chips and turns the attach, connections and tools faces off", async () => {
		const view = renderComposer({
			draftAttachments: [],
			draftPendingSkill: null,
		});
		await fireEvent.input(view.textarea, { target: { value: "x" } });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		expect(
			view.queryByRole("list", { name: "Attached to this message" }),
		).toBeNull();
		expect(view.getByTestId("attach-toggle")).toBeDisabled();
		expect(view.getByTestId("connections-toggle")).toBeDisabled();
		expect(view.getByTestId("composer-tools-trigger")).toBeDisabled();

		await view.rerender({ editing: null });
		await waitFor(() => {
			expect(view.getByTestId("attach-toggle")).toBeEnabled();
			expect(view.getByTestId("composer-tools-trigger")).toBeEnabled();
		});
	});

	it("does not offer to queue an edit behind a running turn", async () => {
		const view = renderComposer({ isGenerating: true });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		expect(view.queryByTestId("queue-button")).not.toBeInTheDocument();

		await view.rerender({ editing: null });
		await fireEvent.input(view.textarea, { target: { value: "queue me" } });
		await waitFor(() => {
			expect(view.getByTestId("queue-button")).toBeInTheDocument();
		});
	});

	it("keeps pasted files out of an edit", async () => {
		const onUploadFiles = vi.fn();
		const view = renderComposer({ onUploadFiles });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		const event = new Event("paste", { bubbles: true, cancelable: true });
		Object.defineProperty(event, "clipboardData", {
			value: {
				types: ["Files"],
				files: [new File(["png"], "shot.png", { type: "image/png" })],
			},
		});
		view.textarea.dispatchEvent(event);

		expect(onUploadFiles).not.toHaveBeenCalled();
	});

	it("says nothing of later replies when there are none", async () => {
		const view = renderComposer();
		await view.rerender({ editing: { text: "Hi", laterReplies: 0 } });

		expect(view.getByTestId("composer-edit-label")).toHaveTextContent(
			"Edit message",
		);
		expect(view.getByTestId("send-button")).not.toHaveClass(
			"btn-danger",
			"btn-solid",
		);
	});

	it("turns the label into one red line, and the send button destructive, when later replies go", async () => {
		const view = renderComposer();
		await view.rerender({ editing: { text: "Hi", laterReplies: 3 } });

		const label = view.getByTestId("composer-edit-label");
		expect(label).toHaveTextContent("3 later replies will be deleted.");
		expect(label).toHaveClass("composer-edit-strip__label--warning");
		expect(view.getByTestId("send-button")).toHaveClass(
			"btn-danger",
			"btn-solid",
		);
	});

	it("keeps a saved draft when the box mounts empty, as it does on a reload", async () => {
		const view = renderComposer({
			draftText: "a saved draft",
			draftVersion: 5,
		});

		await waitFor(() => expect(view.textarea.value).toBe("a saved draft"));
		await new Promise((resolve) => setTimeout(resolve, 30));

		// An empty emission is how the page deletes a draft from the server.
		expect(view.onDraftChange).not.toHaveBeenCalledWith(
			expect.objectContaining({ draftText: "" }),
		);
	});

	it("emits nothing when an edit ends over an empty composer", async () => {
		const view = renderComposer();
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		view.onDraftChange.mockClear();

		await view.rerender({ editing: null });

		await waitFor(() => expect(view.textarea.value).toBe(""));
		await new Promise((resolve) => setTimeout(resolve, 30));
		// An empty emission deletes the saved draft, and a draft this composer
		// never showed (a file with no text, after a switch) is still saved.
		expect(view.onDraftChange).not.toHaveBeenCalled();
	});

	it("turns Cancel off while the edit is going out, and only then", async () => {
		const view = renderComposer();
		await view.rerender({ editing: sentMessage });
		const cancel = view.getByTestId("composer-edit-cancel");
		expect(cancel).toBeEnabled();

		await view.rerender({ disabled: true, isGenerating: true });
		expect(cancel).toBeDisabled();

		// A chat sealed under an open edit must not trap it.
		await view.rerender({ disabled: true, isGenerating: false });
		expect(cancel).toBeEnabled();
	});

	it("keeps what was typed when the count of later replies changes", async () => {
		const view = renderComposer();
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		await fireEvent.input(view.textarea, { target: { value: "edited words" } });

		// The page counts from the list as it stands, so a change there reaches
		// the composer as a new object with the same message.
		await view.rerender({ editing: { ...sentMessage, laterReplies: 4 } });

		await waitFor(() => {
			expect(view.getByTestId("composer-edit-label")).toHaveTextContent(
				"4 later replies will be deleted.",
			);
		});
		expect(view.textarea.value).toBe("edited words");
	});

	// The page's `resetState` clears the edit one flush after the conversation id
	// reaches the composer, so these change them one after the other, as a real
	// switch does: changed together, the effects run in another order.
	it("deletes no draft when the chat changes under an edit with nothing set aside", async () => {
		const view = renderComposer();
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		view.onDraftChange.mockClear();

		await view.rerender({ conversationId: "conv-2" });
		await view.rerender({
			editing: null,
			draftText: "the other chat's draft",
			draftVersion: 5,
		});

		await waitFor(() => {
			expect(view.textarea.value).toBe("the other chat's draft");
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(view.onDraftChange).not.toHaveBeenCalled();
	});

	it("does not carry a set-aside draft into the chat the person moved to", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "for chat one" } });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		view.onDraftChange.mockClear();

		await view.rerender({ conversationId: "conv-2" });
		await view.rerender({ editing: null });

		await waitFor(() => expect(view.textarea.value).toBe(""));
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(view.onDraftChange).not.toHaveBeenCalled();
	});

	it("does not let a draft update fill an emptied edit", async () => {
		const view = renderComposer();
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		await fireEvent.input(view.textarea, { target: { value: "" } });

		await view.rerender({ draftText: "a saved draft", draftVersion: 5 });
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.textarea.value).toBe("");
	});

	it("holds a send queued behind a file until the edit ends, then sends the draft", async () => {
		let uploadDone: ((result: UploadDoneResult) => void) | null = null;
		const onUploadFiles = vi.fn((payload: UploadFilesPayload) => {
			uploadDone = payload.done;
		});
		const view = renderComposer({ onUploadFiles });
		await fireEvent.input(view.textarea, {
			target: { value: "Summarise this" },
		});
		const fileInput = view.container.querySelector(
			'input[type="file"]',
		) as HTMLInputElement;
		await fireEvent.change(fileInput, {
			target: {
				files: [new File(["scan"], "notes.pdf", { type: "application/pdf" })],
			},
		});
		await waitFor(() => expect(onUploadFiles).toHaveBeenCalled());
		await fireEvent.keyDown(view.textarea, { key: "Enter", ctrlKey: true });
		await waitFor(() => {
			expect(
				view.getByText(
					"Message will send automatically when file processing finishes.",
				),
			).toBeDefined();
		});

		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		completeUpload(uploadDone, {
			success: true,
			attachment: {
				artifact: {
					id: "artifact-queued-1",
					type: "source_document",
					retrievalClass: "durable",
					name: "notes.pdf",
					mimeType: "application/pdf",
					sizeBytes: 12,
					conversationId: "conv-1",
					summary: "OCR me",
					createdAt: Date.now(),
					updatedAt: Date.now(),
				},
				promptReady: true,
				promptArtifactId: "normalized-queued-1",
				readinessError: null,
			},
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(view.onSend).not.toHaveBeenCalled();

		await view.rerender({ editing: null });

		await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
		expect(view.onSend).toHaveBeenCalledWith(
			expect.objectContaining({ message: "Summarise this" }),
		);
	});

	it("holds back a send still at its gate when the pencil is pressed", async () => {
		let openGate: (proceed: boolean) => void = () => {};
		const beforeSend = vi.fn(
			() =>
				new Promise<boolean>((resolve) => {
					openGate = resolve;
				}),
		);
		const view = renderComposer({ beforeSend });
		await fireEvent.input(view.textarea, {
			target: { value: "a new message" },
		});
		await fireEvent.click(view.getByTestId("send-button"));
		await waitFor(() => expect(beforeSend).toHaveBeenCalledTimes(1));

		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));
		openGate(true);
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.onSend).not.toHaveBeenCalled();
		await view.rerender({ editing: null });
		await waitFor(() => expect(view.textarea.value).toBe("a new message"));
	});

	it("drops the destructive tint while the send button is off", async () => {
		const view = renderComposer();
		await view.rerender({ editing: { text: "Hi", laterReplies: 3 } });
		const composer = view.getByTestId("message-input") as HTMLTextAreaElement;

		await fireEvent.input(composer, { target: { value: "   " } });

		const send = view.getByTestId("send-button");
		expect(send).toBeDisabled();
		expect(send).not.toHaveClass("btn-danger", "btn-solid");
	});

	it("says '1 later reply' for one", async () => {
		const view = renderComposer();
		await view.rerender({ editing: { text: "Hi", laterReplies: 1 } });

		expect(view.getByTestId("composer-edit-label")).toHaveTextContent(
			"1 later reply will be deleted.",
		);
	});

	it("says it in Hungarian", async () => {
		uiLanguage.set("hu");
		const view = renderComposer();
		await view.rerender({ editing: { text: "Szia", laterReplies: 2 } });

		expect(view.getByTestId("composer-edit-label")).toHaveTextContent(
			"2 későbbi válasz törlődik.",
		);
		expect(
			within(view.getByTestId("composer-edit-strip")).getByRole("button", {
				name: "Mégse",
			}),
		).toBeInTheDocument();
	});

	it("goes straight from one edit to another without losing the draft", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "my draft" } });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		await view.rerender({
			editing: { text: "Another message", laterReplies: 2 },
		});
		await waitFor(() => expect(view.textarea.value).toBe("Another message"));
		await view.rerender({ editing: null });

		await waitFor(() => expect(view.textarea.value).toBe("my draft"));
	});
});

// A turn that stopped or failed puts its words back, joined behind the ones the
// person typed meanwhile. The page works the joined draft out and tells the
// composer which draft version to take even though it is not empty.
describe("MessageInput taking a restored draft over what it holds", () => {
	function artifactOf(id: string, name: string): PendingAttachment["artifact"] {
		return {
			id,
			type: "source_document",
			retrievalClass: "durable",
			name,
			mimeType: "application/pdf",
			sizeBytes: 12,
			conversationId: "conv-1",
			summary: null,
			createdAt: Date.now(),
			updatedAt: Date.now(),
		};
	}

	function attachmentOf(id: string, name: string): PendingAttachment {
		return {
			artifact: artifactOf(id, name),
			promptReady: true,
			promptArtifactId: id,
			readinessError: null,
		};
	}

	function renderComposer(props: Record<string, unknown> = {}) {
		let uploadDone: ((result: UploadDoneResult) => void) | null = null;
		const onSend = vi.fn();
		const onDraftChange = vi.fn();
		const rendered = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onSend,
			onDraftChange,
			onUploadFiles: (payload: UploadFilesPayload) => {
				uploadDone = payload.done;
			},
			...props,
		});
		const textarea = rendered.container.querySelector(
			"textarea",
		) as HTMLTextAreaElement;
		async function pickFile(name: string) {
			const fileInput = rendered.container.querySelector(
				'input[type="file"]',
			) as HTMLInputElement;
			await fireEvent.change(fileInput, {
				target: {
					files: [new File(["x"], name, { type: "application/pdf" })],
				},
			});
		}
		return {
			...rendered,
			onSend,
			onDraftChange,
			textarea,
			pickFile,
			finishUpload: (result: UploadDoneResult) =>
				completeUpload(uploadDone, result),
		};
	}

	const sentMessage = { text: "Plan a weekend by the lake.", laterReplies: 0 };

	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		resetMaxFileUploadSize();
		resetDisabledFileTypeIds();
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		fetchExtractionStatusMock.mockResolvedValue({ jobs: [], readiness: [] });
	});

	it("never lets an ordinary draft update replace the words being typed", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });

		await view.rerender({ draftText: "C typed\n\nB queued", draftVersion: 5 });
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.textarea.value).toBe("C typed");
	});

	it("takes the draft whose version it is told to take, though it holds words", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });

		await view.rerender({
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});

		await waitFor(() => {
			expect(view.textarea.value).toBe("C typed\n\nB queued");
		});
	});

	it("is an ordinary composer again for the next update", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });
		await view.rerender({
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});
		await waitFor(() => {
			expect(view.textarea.value).toBe("C typed\n\nB queued");
		});
		await fireEvent.input(view.textarea, {
			target: { value: "C typed\n\nB queued, and more" },
		});

		await view.rerender({ draftText: "an older save", draftVersion: 6 });
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.textarea.value).toBe("C typed\n\nB queued, and more");
	});

	it("emits nothing for the draft it took: the page already saved it", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });
		await waitFor(() => expect(view.onDraftChange).toHaveBeenCalled());
		view.onDraftChange.mockClear();

		await view.rerender({
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});
		await waitFor(() => {
			expect(view.textarea.value).toBe("C typed\n\nB queued");
		});
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.onDraftChange).not.toHaveBeenCalled();
	});

	it("waits for an open edit to end, and takes the draft then", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(view.textarea.value).toBe(sentMessage.text));

		await view.rerender({
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(view.textarea.value).toBe(sentMessage.text);

		await view.rerender({ editing: null });
		await waitFor(() => {
			expect(view.textarea.value).toBe("C typed\n\nB queued");
		});
	});

	it("keeps the files it holds and adds the restored ones", async () => {
		const view = renderComposer();
		await view.pickFile("held.pdf");
		view.finishUpload({
			success: true,
			attachment: attachmentOf("held-1", "held.pdf"),
		});
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });
		await waitFor(() => expect(view.getByTitle("held.pdf")).toBeTruthy());

		await view.rerender({
			draftText: "C typed\n\nB queued",
			draftAttachments: [
				attachmentOf("held-1", "held.pdf"),
				attachmentOf("restored-1", "restored.pdf"),
			],
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});

		await waitFor(() => expect(view.getByTitle("restored.pdf")).toBeTruthy());
		expect(view.getAllByTitle("held.pdf")).toHaveLength(1);
	});

	it("numbers the pictures it holds first, the restored ones after them", async () => {
		const view = renderComposer({
			pictureRefs: [{ imageFileId: "f1", name: "Red rug" }],
		});
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });

		await view.rerender({
			pictureRefs: [
				{ imageFileId: "f1", name: "Red rug" },
				{ imageFileId: "f2", name: "Mug" },
			],
			draftPictureOrder: ["ref:f2"],
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});

		await waitFor(() => {
			expect(view.textarea.value).toBe("C typed\n\nB queued");
		});
		expect(
			view
				.getAllByTestId("composer-chip-number")
				.map((node) => node.textContent),
		).toEqual(["1", "2"]);
		expect(view.getByLabelText("Picture 1: Red rug")).toBeTruthy();
		expect(view.getByLabelText("Picture 2: Mug")).toBeTruthy();
	});

	it("leaves an upload in flight alone", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });
		await view.pickFile("slow.pdf");
		await waitFor(() =>
			expect(view.getByTestId("composer-chip-upload")).toBeTruthy(),
		);

		await view.rerender({
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});
		await waitFor(() => {
			expect(view.textarea.value).toBe("C typed\n\nB queued");
		});
		expect(view.getByTestId("composer-chip-upload")).toHaveTextContent(
			"slow.pdf",
		);

		view.finishUpload({
			success: true,
			attachment: attachmentOf("slow-1", "slow.pdf"),
		});
		await waitFor(() => {
			expect(view.getByTestId("composer-chip-attachment")).toHaveTextContent(
				"slow.pdf",
			);
		});
	});

	it("does not send, behind a file, words the person has not seen", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "C typed" } });
		await view.pickFile("slow.pdf");
		await waitFor(() =>
			expect(view.getByTestId("composer-chip-upload")).toBeTruthy(),
		);
		await fireEvent.keyDown(view.textarea, { key: "Enter", ctrlKey: true });
		await waitFor(() => {
			expect(
				view.getByText(
					"Message will send automatically when file processing finishes.",
				),
			).toBeTruthy();
		});

		await view.rerender({
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});
		await waitFor(() => {
			expect(view.textarea.value).toBe("C typed\n\nB queued");
		});
		view.finishUpload({
			success: true,
			attachment: attachmentOf("slow-1", "slow.pdf"),
		});
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.onSend).not.toHaveBeenCalled();
		expect(view.textarea.value).toBe("C typed\n\nB queued");
	});
});

// The chat page is reused when the person moves to another chat, and so is its
// composer. What was typed belongs to the chat it was typed in, so on a real
// switch the page asks (`resetRequest`) and the composer empties, then shows the
// next chat's own saved draft. A composer is never emptied by its conversation
// id changing: the landing page's gets one when its prepared conversation is
// made, while the person is typing.
describe("MessageInput when another chat replaces the one on screen", () => {
	function attachmentOf(id: string, name: string): PendingAttachment {
		return {
			artifact: {
				id,
				type: "source_document",
				retrievalClass: "durable",
				name,
				mimeType: "application/pdf",
				sizeBytes: 12,
				conversationId: "conv-1",
				summary: null,
				createdAt: Date.now(),
				updatedAt: Date.now(),
			},
			promptReady: true,
			promptArtifactId: id,
			readinessError: null,
		};
	}

	const linkedSource = {
		displayArtifactId: "source-a",
		promptArtifactId: "source-a-prompt",
		familyArtifactIds: ["source-a", "source-a-prompt"],
		name: "Source of A.pdf",
		type: "document" as const,
	};

	function renderComposer(props: Record<string, unknown> = {}) {
		const uploads: Array<(result: UploadDoneResult) => void> = [];
		const onSend = vi.fn();
		const onDraftChange = vi.fn();
		const rendered = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			composerCommandRegistryEnabled: true,
			onSend,
			onDraftChange,
			onUploadFiles: (payload: UploadFilesPayload) => {
				uploads.push(payload.done);
			},
			...props,
		});
		const textarea = rendered.container.querySelector(
			"textarea",
		) as HTMLTextAreaElement;
		async function pickFile(name: string) {
			const fileInput = rendered.container.querySelector(
				'input[type="file"]',
			) as HTMLInputElement;
			await fireEvent.change(fileInput, {
				target: {
					files: [new File(["x"], name, { type: "application/pdf" })],
				},
			});
		}
		return {
			...rendered,
			onSend,
			onDraftChange,
			textarea,
			pickFile,
			finishUpload: (index: number, result: UploadDoneResult) =>
				completeUpload(uploads[index] ?? null, result),
		};
	}

	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		resetMaxFileUploadSize();
		resetDisabledFileTypeIds();
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		fetchExtractionStatusMock.mockResolvedValue({ jobs: [], readiness: [] });
	});

	it("is not emptied by its conversation id changing under the words being typed", async () => {
		const view = renderComposer({
			conversationId: null,
			ensureConversation: async () => "prepared-1",
		});
		await fireEvent.input(view.textarea, {
			target: { value: "typed on the landing page" },
		});
		await waitFor(() => expect(view.onDraftChange).toHaveBeenCalled());
		view.onDraftChange.mockClear();

		await view.rerender({ conversationId: "prepared-1" });
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.textarea.value).toBe("typed on the landing page");
		// Nothing was cleared, so nothing says the draft is gone.
		expect(view.onDraftChange).not.toHaveBeenCalledWith(
			expect.objectContaining({ draftText: "" }),
		);
	});

	it("empties for the next chat when the page asks, and shows that chat's draft", async () => {
		const view = renderComposer({
			draftText: "for A",
			draftAttachments: [attachmentOf("a-file", "a-file.pdf")],
			draftLinkedSources: [linkedSource],
			draftPendingSkill: {
				id: "skill-a",
				ownership: "user",
				displayName: "Skill of A",
			},
			draftAtlasMode: true,
			draftAtlasProfile: "in-depth",
			draftVersion: 1,
		});
		await waitFor(() => expect(view.textarea.value).toBe("for A"));
		await waitFor(() => expect(view.getByTitle("a-file.pdf")).toBeTruthy());
		expect(view.getByText("Skill of A")).toBeTruthy();

		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "B's own draft",
			draftAttachments: [],
			draftLinkedSources: [],
			draftPendingSkill: null,
			draftAtlasMode: false,
			draftAtlasProfile: null,
			draftVersion: 7,
		});

		await waitFor(() => expect(view.textarea.value).toBe("B's own draft"));
		expect(view.queryByTitle("a-file.pdf")).toBeNull();
		expect(view.queryByText("Source of A.pdf")).toBeNull();
		expect(view.queryByText("Skill of A")).toBeNull();
		expect(view.queryByTestId("composer-chip-atlas")).toBeNull();
	});

	it("empties for a chat with no draft", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "for A" } });

		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "",
			draftVersion: 0,
		});

		await waitFor(() => expect(view.textarea.value).toBe(""));
	});

	it("shows a draft that holds a file and no words", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "for A" } });

		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "",
			draftAttachments: [attachmentOf("b-file", "b-file.pdf")],
			draftVersion: 7,
		});

		await waitFor(() => expect(view.getByTitle("b-file.pdf")).toBeTruthy());
		expect(view.textarea.value).toBe("");
	});

	it("empties once per request: words typed in the next chat stay", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "for A" } });
		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "",
			draftVersion: 0,
		});
		await waitFor(() => expect(view.textarea.value).toBe(""));
		await fireEvent.input(view.textarea, { target: { value: "for B" } });

		await view.rerender({ draftText: "a save of B", draftVersion: 8 });
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.textarea.value).toBe("for B");
	});

	it("drops the answer of an upload still going: the file belonged to the chat that was left", async () => {
		const view = renderComposer();
		await view.pickFile("slow.pdf");
		await waitFor(() =>
			expect(view.getByTestId("composer-chip-upload")).toBeTruthy(),
		);

		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "",
			draftVersion: 0,
		});
		await waitFor(() =>
			expect(view.queryByTestId("composer-chip-upload")).toBeNull(),
		);
		view.finishUpload(0, {
			success: true,
			attachment: attachmentOf("slow-1", "slow.pdf"),
		});
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.queryByTitle("slow.pdf")).toBeNull();
	});

	it("keeps counting right for the next chat's own uploads", async () => {
		const view = renderComposer();
		await view.pickFile("slow.pdf");
		await waitFor(() =>
			expect(view.getByTestId("composer-chip-upload")).toBeTruthy(),
		);
		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "",
			draftVersion: 0,
		});
		await waitFor(() =>
			expect(view.queryByTestId("composer-chip-upload")).toBeNull(),
		);

		await view.pickFile("fresh.pdf");
		await waitFor(() =>
			expect(view.getByTestId("composer-chip-upload")).toBeTruthy(),
		);
		// The old chat's upload answers while the new chat's is still going.
		view.finishUpload(0, {
			success: true,
			attachment: attachmentOf("slow-1", "slow.pdf"),
		});
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(view.getByTestId("composer-chip-upload")).toHaveTextContent(
			"fresh.pdf",
		);

		view.finishUpload(1, {
			success: true,
			attachment: attachmentOf("fresh-1", "fresh.pdf"),
		});
		await waitFor(() => {
			expect(view.getByTestId("composer-chip-attachment")).toHaveTextContent(
				"fresh.pdf",
			);
		});
		await fireEvent.input(view.textarea, { target: { value: "for B" } });
		expect(view.getByTestId("send-button")).toBeEnabled();
	});

	it("sends nothing queued behind a file for the chat that was left", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "for A" } });
		await view.pickFile("slow.pdf");
		await waitFor(() =>
			expect(view.getByTestId("composer-chip-upload")).toBeTruthy(),
		);
		await fireEvent.keyDown(view.textarea, { key: "Enter", ctrlKey: true });
		await waitFor(() => {
			expect(
				view.getByText(
					"Message will send automatically when file processing finishes.",
				),
			).toBeTruthy();
		});

		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "",
			draftVersion: 0,
		});
		await waitFor(() => expect(view.textarea.value).toBe(""));
		view.finishUpload(0, {
			success: true,
			attachment: attachmentOf("slow-1", "slow.pdf"),
		});
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.onSend).not.toHaveBeenCalled();
	});

	it("emits nothing of its own when it empties: the page saved the chat's words first", async () => {
		const view = renderComposer();
		await fireEvent.input(view.textarea, { target: { value: "for A" } });
		await waitFor(() => expect(view.onDraftChange).toHaveBeenCalled());
		view.onDraftChange.mockClear();

		await view.rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "B's own draft",
			draftVersion: 7,
		});
		await waitFor(() => expect(view.textarea.value).toBe("B's own draft"));
		await new Promise((resolve) => setTimeout(resolve, 30));

		expect(view.onDraftChange).not.toHaveBeenCalled();
	});

	// The send gate (the page's privacy check, an open step save) can take
	// seconds, and a chat can be opened meanwhile. The words were typed in the
	// chat that was left; the page has saved them there.
	describe("a send still waiting at its gate", () => {
		it("is dropped when another chat replaces the one on screen", async () => {
			let openGate: (proceed: boolean) => void = () => {};
			const beforeSend = vi.fn(
				() =>
					new Promise<boolean>((resolve) => {
						openGate = resolve;
					}),
			);
			const view = renderComposer({ beforeSend });
			await fireEvent.input(view.textarea, { target: { value: "for A" } });
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(beforeSend).toHaveBeenCalledTimes(1));

			await view.rerender({
				conversationId: "conv-2",
				resetRequest: 1,
				draftText: "B's own draft",
				draftVersion: 7,
			});
			await waitFor(() => expect(view.textarea.value).toBe("B's own draft"));
			openGate(true);
			await new Promise((resolve) => setTimeout(resolve, 30));

			expect(view.onSend).not.toHaveBeenCalled();
			expect(view.textarea.value).toBe("B's own draft");
		});

		it("leaves the next chat able to send at once, and the dropped gate's answer does not undo that", async () => {
			let openGate: (proceed: boolean) => void = () => {};
			let openSecondGate: (proceed: boolean) => void = () => {};
			const beforeSend = vi
				.fn<() => Promise<boolean>>()
				.mockImplementationOnce(
					() =>
						new Promise<boolean>((resolve) => {
							openGate = resolve;
						}),
				)
				.mockImplementationOnce(
					() =>
						new Promise<boolean>((resolve) => {
							openSecondGate = resolve;
						}),
				)
				.mockResolvedValue(true);
			const view = renderComposer({ beforeSend });
			await fireEvent.input(view.textarea, { target: { value: "for A" } });
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(beforeSend).toHaveBeenCalledTimes(1));
			await view.rerender({
				conversationId: "conv-2",
				resetRequest: 1,
				draftText: "",
				draftVersion: 0,
			});

			// The old gate is still open when the person sends in the new chat.
			await fireEvent.input(view.textarea, { target: { value: "for B" } });
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(beforeSend).toHaveBeenCalledTimes(2));
			openGate(true);
			await new Promise((resolve) => setTimeout(resolve, 30));
			// B's own gate is still the one holding its send: A's answer let nothing go.
			expect(view.onSend).not.toHaveBeenCalled();
			expect(view.getByTestId("send-button")).toBeDisabled();

			openSecondGate(true);
			await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
			expect(view.onSend).toHaveBeenCalledWith(
				expect.objectContaining({ message: "for B", conversationId: "conv-2" }),
			);
		});

		it("still goes out when nothing replaced the chat", async () => {
			let openGate: (proceed: boolean) => void = () => {};
			const beforeSend = vi.fn(
				() =>
					new Promise<boolean>((resolve) => {
						openGate = resolve;
					}),
			);
			const view = renderComposer({ beforeSend });
			await fireEvent.input(view.textarea, { target: { value: "for A" } });
			await fireEvent.click(view.getByTestId("send-button"));
			await waitFor(() => expect(beforeSend).toHaveBeenCalledTimes(1));

			openGate(true);

			await waitFor(() => expect(view.onSend).toHaveBeenCalledTimes(1));
			expect(view.onSend).toHaveBeenCalledWith(
				expect.objectContaining({ message: "for A" }),
			);
		});
	});

	// The store that names the open chat changes whenever the shell, the sidebar
	// or a search result says so, which can be after the page has already given
	// the composer its draft (a reload, Back). On the chat page `resetRequest`
	// empties the composer, so the store must not.
	describe("the store that names the open chat", () => {
		beforeEach(() => {
			currentConversationId.set(null);
		});

		afterEach(() => {
			currentConversationId.set(null);
		});

		it("does not wipe a draft that holds a file and no words, when it names the chat after the draft is in", async () => {
			const view = renderComposer({
				resetRequest: 0,
				draftText: "",
				draftAttachments: [attachmentOf("a-file", "a-file.pdf")],
				draftVersion: 1,
			});
			await waitFor(() => expect(view.getByTitle("a-file.pdf")).toBeTruthy());

			currentConversationId.set("conv-1");
			await tick();
			await new Promise((resolve) => setTimeout(resolve, 30));

			expect(view.getByTitle("a-file.pdf")).toBeTruthy();
		});

		it("does not wipe the next chat's file-only draft when it names the chat after a switch", async () => {
			const view = renderComposer({ resetRequest: 0 });
			currentConversationId.set("conv-1");
			await tick();

			await view.rerender({
				conversationId: "conv-2",
				resetRequest: 1,
				draftText: "",
				draftAttachments: [attachmentOf("b-file", "b-file.pdf")],
				draftVersion: 7,
			});
			await waitFor(() => expect(view.getByTitle("b-file.pdf")).toBeTruthy());
			currentConversationId.set("conv-2");
			await tick();
			await new Promise((resolve) => setTimeout(resolve, 30));

			expect(view.getByTitle("b-file.pdf")).toBeTruthy();
		});

		it("saves the next keystroke with the file the draft held", async () => {
			const view = renderComposer({
				resetRequest: 0,
				draftText: "",
				draftAttachments: [attachmentOf("a-file", "a-file.pdf")],
				draftVersion: 1,
			});
			await waitFor(() => expect(view.getByTitle("a-file.pdf")).toBeTruthy());
			currentConversationId.set("conv-1");
			await tick();

			await fireEvent.input(view.textarea, { target: { value: "x" } });

			await waitFor(() =>
				expect(view.onDraftChange).toHaveBeenCalledWith(
					expect.objectContaining({
						draftText: "x",
						selectedAttachmentIds: ["a-file"],
					}),
				),
			);
		});

		it("still focuses an empty composer when it names another chat", async () => {
			const view = renderComposer({ resetRequest: 0 });
			view.textarea.blur();

			currentConversationId.set("conv-1");

			await waitFor(() => expect(document.activeElement).toBe(view.textarea));
		});

		it("still empties the composer of a host that does not pass resetRequest (the landing page)", async () => {
			const view = renderComposer();
			await view.pickFile("a-file.pdf");
			view.finishUpload(0, {
				success: true,
				attachment: attachmentOf("a-file", "a-file.pdf"),
			});
			await waitFor(() => expect(view.getByTitle("a-file.pdf")).toBeTruthy());

			currentConversationId.set("conv-1");

			await waitFor(() => expect(view.queryByTitle("a-file.pdf")).toBeNull());
		});
	});
});

// The Feature Guide's Show me asks for a control by name and the control that
// carries the name rings itself. Attach file, From your Library and Atlas
// report are rows of the "+" menu, so the composer opens the menu for them: it
// only reads the request, and the row's own marker takes it when the row mounts.
// Thinking is on the bar and needs no menu.
describe("MessageInput and the guide's Show me", () => {
	let restoreLayout: () => void = () => undefined;
	const atlasOffered = { enabled: true, configured: true, reasonCode: null };

	beforeEach(() => {
		vi.clearAllMocks();
		localStorage.clear();
		uiLanguage.set("en");
		selectedModel.set("model1");
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		discoverSkillsMock.mockResolvedValue([]);
		setConversationMemoryIncognitoMock.mockResolvedValue({});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		spotlightRequest.set(null);
	});

	afterEach(() => {
		restoreLayout();
		restoreLayout = () => undefined;
		vi.useRealTimers();
		spotlightRequest.set(null);
	});

	/**
	 * jsdom lays nothing out, so by default no marker finds its control on
	 * screen and none takes a request. This gives every element a box, which is
	 * what lets a marker take the request, and holds the animation frame its
	 * ring waits for so the test can step it.
	 */
	function withLayout() {
		vi.useFakeTimers({
			toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
		});
		restoreLayout = stubLayoutForSpotlight();
	}

	/** Long enough for anything the composer would still do on its own. */
	async function settle() {
		await tick();
		await new Promise((resolve) => setTimeout(resolve, 30));
		await tick();
	}

	function pressEscape() {
		window.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
		);
	}

	function menuIsOpen(view: { getByTestId: (id: string) => HTMLElement }) {
		return (
			view
				.getByTestId("composer-tools-trigger")
				.getAttribute("aria-expanded") === "true"
		);
	}

	it("opens the + menu for a control that lives in it, and leaves the request to the row", async () => {
		requestSpotlight("composer.library");

		const view = render(MessageInput);

		await waitFor(() =>
			expect(view.getByTestId("composer-tools-menu")).toBeInTheDocument(),
		);
		expect(menuIsOpen(view)).toBe(true);
		// The composer only read the request. Without layout the row's marker
		// leaves it too, so it is still waiting: nothing but a marker takes one.
		expect(pendingSpotlight(get(spotlightRequest))).toBe("composer.library");
	});

	it("opens the menu when the request comes while the composer is already on screen", async () => {
		const view = render(MessageInput, { atlasAvailability: atlasOffered });
		await settle();
		expect(menuIsOpen(view)).toBe(false);

		requestSpotlight("composer.atlas");

		await waitFor(() => expect(menuIsOpen(view)).toBe(true));
		expect(view.getByTestId("composer-menu-atlas")).toBeInTheDocument();
	});

	it.each([
		["composer.thinking", "thinking-toggle"],
		["composer.library", "composer-menu-library"],
		["composer.atlas", "composer-menu-atlas"],
	] as const)(
		"rings the row for %s once the menu has opened",
		async (spotlight, rowTestId) => {
			withLayout();
			requestSpotlight(spotlight);

			const view = render(MessageInput, { atlasAvailability: atlasOffered });

			await waitFor(() =>
				expect(view.getByTestId(rowTestId)).toBeInTheDocument(),
			);
			// The row took it as it mounted.
			expect(get(spotlightRequest)).toBeNull();
			vi.advanceTimersToNextFrame();
			expect(view.getByTestId(rowTestId)).toHaveClass("spotlight-ring");
		},
	);

	it("rings the Attach pill and opens no menu", async () => {
		withLayout();
		requestSpotlight("composer.attach");

		const view = render(MessageInput);
		await tick();

		expect(get(spotlightRequest)).toBeNull();
		vi.advanceTimersToNextFrame();
		expect(view.getByTestId("attach-toggle")).toHaveClass("spotlight-ring");
		expect(menuIsOpen(view)).toBe(false);
		expect(view.queryByTestId("composer-tools-menu")).toBeNull();
	});

	it("does not open the menu for a control that is not in it", async () => {
		// No layout, so the Attach request stays pending: the composer had every
		// chance to open the menu for it and must not.
		requestSpotlight("composer.attach");

		const view = render(MessageInput);
		await settle();

		expect(menuIsOpen(view)).toBe(false);
		expect(pendingSpotlight(get(spotlightRequest))).toBe("composer.attach");

		requestSpotlight("sidebar.search");
		await settle();

		expect(menuIsOpen(view)).toBe(false);
	});

	it("does not open the menu for a request that has lapsed", async () => {
		requestSpotlight("composer.atlas", Date.now() - 10_000);

		const view = render(MessageInput, { atlasAvailability: atlasOffered });
		await settle();

		expect(menuIsOpen(view)).toBe(false);
		expect(view.queryByTestId("composer-tools-menu")).toBeNull();
	});

	// The person closes the menu while the request is still waiting for a row
	// (here nothing takes it, as when the row is not there). Closing is theirs
	// to decide: the composer does not open the menu again for the same request.
	it("does not open the menu again once the person has closed it", async () => {
		requestSpotlight("composer.atlas");
		const view = render(MessageInput, { atlasAvailability: atlasOffered });
		await waitFor(() => expect(menuIsOpen(view)).toBe(true));
		expect(pendingSpotlight(get(spotlightRequest))).toBe("composer.atlas");

		pressEscape();
		await tick();
		expect(menuIsOpen(view)).toBe(false);
		await settle();

		expect(menuIsOpen(view)).toBe(false);
		expect(pendingSpotlight(get(spotlightRequest))).toBe("composer.atlas");
	});

	it("does not open the menu again after a row has taken the request", async () => {
		withLayout();
		requestSpotlight("composer.library");
		const view = render(MessageInput);
		await waitFor(() => expect(menuIsOpen(view)).toBe(true));
		expect(get(spotlightRequest)).toBeNull();

		pressEscape();
		await tick();
		expect(menuIsOpen(view)).toBe(false);
		vi.advanceTimersToNextFrame();
		await tick();

		expect(menuIsOpen(view)).toBe(false);
	});

	it("opens the menu again for the next request", async () => {
		requestSpotlight("composer.thinking");
		const view = render(MessageInput);
		await waitFor(() => expect(menuIsOpen(view)).toBe(true));
		pressEscape();
		await tick();
		expect(menuIsOpen(view)).toBe(false);

		requestSpotlight("composer.library");

		await waitFor(() => expect(menuIsOpen(view)).toBe(true));
	});

	it("leaves a menu the person opened open", async () => {
		const view = render(MessageInput);
		await fireEvent.click(view.getByTestId("composer-tools-trigger"));
		expect(menuIsOpen(view)).toBe(true);

		requestSpotlight("composer.library");
		await settle();

		// Not toggled shut.
		expect(menuIsOpen(view)).toBe(true);
		expect(view.getByTestId("composer-tools-menu")).toBeInTheDocument();
	});

	// Home reads the landing page's saved draft from the server a moment after it
	// opens, and a draft that is applied shuts the "+" menu. Shut a moment after
	// Show me opened it, the menu would flash and take its ring with it.
	it("leaves the menu open when a saved draft arrives after Show me opened it", async () => {
		requestSpotlight("composer.library");
		const view = render(MessageInput, { draftVersion: 0 });
		await waitFor(() => expect(menuIsOpen(view)).toBe(true));

		await view.rerender({ draftText: "my words", draftVersion: 5 });
		await settle();

		expect(view.container.querySelector("textarea")).toHaveValue("my words");
		expect(menuIsOpen(view)).toBe(true);
	});

	// The exemption is for the menu Show me opened, and for as long as its
	// request lives; any other draft that is applied still shuts the menu.
	it("still shuts a menu the person opened when a draft is applied", async () => {
		const view = render(MessageInput, { draftVersion: 0 });
		await fireEvent.click(view.getByTestId("composer-tools-trigger"));
		expect(menuIsOpen(view)).toBe(true);

		await view.rerender({ draftText: "my words", draftVersion: 5 });
		await settle();

		expect(view.container.querySelector("textarea")).toHaveValue("my words");
		expect(menuIsOpen(view)).toBe(false);
	});

	it("shuts the menu Show me opened for a draft that arrives after its six seconds", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			requestSpotlight("composer.library");
			const view = render(MessageInput, { draftVersion: 0 });
			await waitFor(() => expect(menuIsOpen(view)).toBe(true));

			vi.setSystemTime(Date.now() + 10_000);
			await view.rerender({ draftText: "my words", draftVersion: 5 });
			await settle();

			expect(menuIsOpen(view)).toBe(false);
		} finally {
			vi.useRealTimers();
		}
	});

	it("does not open the menu of a composer that is switched off", async () => {
		requestSpotlight("composer.library");

		const view = render(MessageInput, { disabled: true });
		await settle();

		expect(view.getByTestId("composer-tools-trigger")).toBeDisabled();
		expect(menuIsOpen(view)).toBe(false);
		expect(view.queryByTestId("composer-tools-menu")).toBeNull();
	});

	it("does not open the menu while a sent message is being edited", async () => {
		const view = render(MessageInput, {
			conversationId: "conv-1",
			editing: { text: "Plan a weekend by the lake.", laterReplies: 0 },
		});
		await settle();

		requestSpotlight("composer.library");
		await settle();

		expect(view.getByTestId("composer-tools-trigger")).toBeDisabled();
		expect(menuIsOpen(view)).toBe(false);
	});
});

it("does not claim a native /remember save until its durable operation applies", async () => {
	clearToasts();
	sessionStorage.clear();
	addMemoryNoteMock.mockResolvedValue({
		operation: { id: "native-op", status: "queued" },
	});
	memoryOperationRead.mockRejectedValue(new Error("offline"));
	render(MessageInput, {
		conversationId: "native-chat",
		composerCommandRegistryEnabled: true,
	});
	const input = screen.getByPlaceholderText("Type a message...");
	await fireEvent.input(input, { target: { value: "/remember green kayak" } });
	await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
	await waitFor(() => expect(memoryOperationRead).toHaveBeenCalled());
	expect(
		get(toasts).some((toast) => toast.message === "Saved to memory."),
	).toBe(false);
	expect(getPendingMemoryNotes("native-chat")).toHaveLength(1);
	memoryOperationRead.mockResolvedValue({ id: "native-op", status: "applied" });
	await fireEvent.focus(window);
	await waitFor(() =>
		expect(
			get(toasts).some((toast) => toast.message === "Saved to memory."),
		).toBe(true),
	);
	expect(getPendingMemoryNotes("native-chat")).toEqual([]);
	clearToasts();
	sessionStorage.clear();
});

describe("MessageInput with Send with Enter", () => {
	const COARSE_POINTER = "(hover: none) and (pointer: coarse)";
	const sentMessage = { text: "Plan a weekend by the lake.", laterReplies: 0 };

	/** A touch-only screen, as `isTouchDevice` asks for it. */
	function stubTouchScreen() {
		Object.defineProperty(window, "matchMedia", {
			configurable: true,
			writable: true,
			value: (query: string) => ({
				matches: query === COARSE_POINTER,
				media: query,
				onchange: null,
				addEventListener: () => {},
				removeEventListener: () => {},
				addListener: () => {},
				removeListener: () => {},
				dispatchEvent: () => false,
			}),
		});
	}

	function composerBox(view: {
		getByPlaceholderText: (text: string) => HTMLElement;
	}) {
		return view.getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
	}

	beforeEach(() => {
		vi.clearAllMocks();
		uiLanguage.set("en");
		selectedModel.set("model1");
		resetMaxFileUploadSize();
		fetchKnowledgeLibraryMock.mockResolvedValue({
			documents: [],
			results: [],
			workflows: [],
		});
		fetchActiveCapabilitiesMock.mockResolvedValue({
			served: [],
			defaultOn: [],
			accounts: [],
		});
		sendWithEnter.set(true);
	});

	afterEach(() => {
		sendWithEnter.set(false);
		Reflect.deleteProperty(window, "matchMedia");
	});

	it("sends on Enter and empties the box", async () => {
		const onSend = vi.fn();
		const view = render(MessageInputWrapper, { onSend });
		const input = composerBox(view);

		await fireEvent.input(input, { target: { value: "Hello World" } });
		const notPrevented = await fireEvent.keyDown(input, { key: "Enter" });

		// Prevented, so the textarea writes no new line for the Enter that sent.
		expect(notPrevented).toBe(false);
		expect(onSend).toHaveBeenCalledTimes(1);
		expect(onSend).toHaveBeenCalledWith("Hello World");
		await waitFor(() => expect(input.value).toBe(""));
	});

	it("leaves Shift+Enter and Alt+Enter to write a new line", async () => {
		const onSend = vi.fn();
		const view = render(MessageInputWrapper, { onSend });
		const input = composerBox(view);
		await fireEvent.input(input, { target: { value: "Line 1" } });

		const shift = await fireEvent.keyDown(input, {
			key: "Enter",
			shiftKey: true,
		});
		const alt = await fireEvent.keyDown(input, { key: "Enter", altKey: true });

		expect(shift).toBe(true);
		expect(alt).toBe(true);
		expect(onSend).not.toHaveBeenCalled();
		expect(input.value).toBe("Line 1");
	});

	it("still sends on Ctrl+Enter", async () => {
		const onSend = vi.fn();
		const view = render(MessageInputWrapper, { onSend });
		const input = composerBox(view);

		await fireEvent.input(input, { target: { value: "Old habits" } });
		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

		expect(onSend).toHaveBeenCalledWith("Old habits");
	});

	it("queues the next message on Enter while a reply runs", async () => {
		const onQueue = vi.fn();
		const view = render(MessageInputWrapper, { isGenerating: true, onQueue });
		const input = composerBox(view);

		await fireEvent.input(input, { target: { value: "Queue this next" } });
		await fireEvent.keyDown(input, { key: "Enter" });

		expect(onQueue).toHaveBeenCalledTimes(1);
		expect(onQueue).toHaveBeenCalledWith("Queue this next");
		expect(input.value).toBe("");
	});

	it("never sends on the Enter an input method picks a word with", async () => {
		const onSend = vi.fn();
		const view = render(MessageInputWrapper, { onSend });
		const input = composerBox(view);
		await fireEvent.input(input, { target: { value: "にほん" } });

		await fireEvent.keyDown(input, { key: "Enter", isComposing: true });
		// Safari's keydown for the Enter that ends a composition says so only
		// through keyCode 229.
		await fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });

		expect(onSend).not.toHaveBeenCalled();
		expect(input.value).toBe("にほん");
	});

	it("keeps Enter for a new line on a touch-only screen, and Ctrl+Enter still sends", async () => {
		stubTouchScreen();
		const onSend = vi.fn();
		const view = render(MessageInputWrapper, { onSend });
		const input = composerBox(view);
		await fireEvent.input(input, { target: { value: "From a phone" } });

		const notPrevented = await fireEvent.keyDown(input, { key: "Enter" });

		expect(notPrevented).toBe(true);
		expect(onSend).not.toHaveBeenCalled();

		await fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
		expect(onSend).toHaveBeenCalledWith("From a phone");
	});

	it("picks the highlighted command on Enter while the command tray is open, and sends nothing", async () => {
		const onSend = vi.fn();
		const view = render(MessageInput, {
			composerCommandRegistryEnabled: true,
			onSend,
		});
		const input = composerBox(view);

		await fireEvent.input(input, { target: { value: "/web" } });
		await fireEvent.keyDown(input, { key: "Enter" });

		expect(
			view.getByRole("button", { name: "Remove Web search" }),
		).toBeInTheDocument();
		expect(onSend).not.toHaveBeenCalled();
	});

	it("follows the switch as it changes, in the composer already on screen", async () => {
		sendWithEnter.set(false);
		const onSend = vi.fn();
		const view = render(MessageInputWrapper, { onSend });
		const input = composerBox(view);
		await fireEvent.input(input, { target: { value: "First words" } });

		await fireEvent.keyDown(input, { key: "Enter" });
		expect(onSend).not.toHaveBeenCalled();

		sendWithEnter.set(true);
		await fireEvent.keyDown(input, { key: "Enter" });
		expect(onSend).toHaveBeenCalledWith("First words");
	});

	it("sends an edit on Enter, and Shift+Enter writes a new line in it", async () => {
		const onEditSubmit = vi.fn();
		const onEditCancel = vi.fn();
		const view = render(MessageInput, {
			conversationId: "conv-1",
			attachmentsEnabled: true,
			onSend: vi.fn(),
			onDraftChange: vi.fn(),
			onEditSubmit,
			onEditCancel,
		});
		const textarea = view.container.querySelector(
			"textarea",
		) as HTMLTextAreaElement;
		await view.rerender({ editing: sentMessage });
		await waitFor(() => expect(textarea.value).toBe(sentMessage.text));

		const shift = await fireEvent.keyDown(textarea, {
			key: "Enter",
			shiftKey: true,
		});
		expect(shift).toBe(true);
		expect(onEditSubmit).not.toHaveBeenCalled();

		await fireEvent.input(textarea, { target: { value: "Plan it again" } });
		await fireEvent.keyDown(textarea, { key: "Enter" });

		expect(onEditSubmit).toHaveBeenCalledWith("Plan it again");
		expect(onEditCancel).not.toHaveBeenCalled();
	});
});

// The passage/selection pills are one wrapping row above the field. The chat
// composer and a phone's docked (Document-panel) composer keep them; the
// expanded desktop panel's docked composer draws the field and the send alone
// (`dockKind`, owner 2026-12). jsdom cannot measure a wrap, so the geometry
// contract is read from the quote owner's stylesheet and the grouping is
// asserted in the DOM.
describe("MessageInput quote pills", () => {
	function quoteCss() {
		return readFileSync(
			`${process.cwd()}/src/lib/styles/kit/91-document.css`,
			"utf-8",
		);
	}

	function rule(selector: string): string {
		const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
		return (
			quoteCss().match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? ""
		);
	}

	function renderQuotes(
		props: Record<string, unknown> = {},
		conversationId = "conv-quote-pills",
	) {
		return {
			conversationId,
			...render(MessageInput, {
				conversationId,
				attachmentsEnabled: true,
				...props,
			}),
		};
	}

	async function addQuote(
		conversationId: string,
		quote: Parameters<typeof requestComposerQuote>[1],
	) {
		// The composer registers its receiver in an effect; give it one tick.
		await tick();
		expect(requestComposerQuote(conversationId, quote)).toBe(true);
		await tick();
	}

	function passage(text: string, title: string) {
		return {
			kind: "passage" as const,
			text: `${title}: “${text}”`,
			title,
		};
	}

	function board(label: string) {
		return {
			kind: "board" as const,
			text: `Weekend board: “${label}”`,
			title: "Weekend board",
			label,
			selection: { artifactId: "artifact-1", blockIds: ["block-1"] },
		};
	}

	it("puts several passage and selection pills in one wrapping row above the field", async () => {
		const view = renderQuotes({}, "conv-quote-group");
		// An outline quote keeps the chip row itself on screen, so the test can
		// see that the pills live outside it.
		await addQuote(view.conversationId, {
			kind: "outline",
			text: "A quoted section of the document.",
		});
		await addQuote(
			view.conversationId,
			passage("The first selected passage.", "Notes"),
		);
		await addQuote(view.conversationId, board("Museum, 14:00"));

		await waitFor(() =>
			expect(view.getAllByTestId("composer-passage-quote")).toHaveLength(1),
		);
		const group = view.getByTestId("composer-quote-group");
		expect(group.querySelectorAll(".composer-quote")).toHaveLength(2);
		expect(view.getByTestId("composer-board-quote")).toBe(group.children[1]);
		// The pills no longer live inside the chip row: that row is for
		// attachments, linked documents and outline quote chips.
		expect(
			view.getByTestId("composer-chip-row").querySelector(".composer-quote"),
		).toBeNull();
		expect(view.getByTestId("composer-chip-quote")).toBeInTheDocument();
		// Above the field, as the kit's 3.0 composer places the quote row.
		const field = view.getByTestId("message-input");
		expect(
			group.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("keeps the outline quote as a chip, since only passage pills group", async () => {
		const view = renderQuotes({}, "conv-quote-outline");
		await addQuote(view.conversationId, {
			kind: "outline",
			text: "A quoted section of the document.",
		});

		await waitFor(() =>
			expect(view.queryByTestId("composer-chip-quote")).not.toBeNull(),
		);
		expect(view.queryByTestId("composer-quote-group")).toBeNull();
		expect(view.queryAllByTestId("composer-passage-quote")).toHaveLength(0);
	});

	it("draws the passage and selection pill above a phone's docked composer, and drops it there", async () => {
		const view = renderQuotes(
			{
				docked: true,
				dockKind: "phone",
				hasQueuedMessage: true,
				queuedMessagePreview: "The follow-up waiting behind this reply",
			},
			"conv-quote-docked-phone",
		);
		await addQuote(
			view.conversationId,
			passage("A passage selected in the Document.", "Trip plan"),
		);
		await addQuote(view.conversationId, board("Dinner, 19:30"));

		// The queue strip and the field are untouched.
		expect(view.getByTestId("queued-message-banner")).toHaveTextContent(
			"The follow-up waiting behind this reply",
		);
		expect(view.getByTestId("message-input")).toBeInTheDocument();
		// The panel covers the chat on a phone, so the docked composer's pill is the
		// only way to see and remove the quote: it stays, with its own X.
		const group = view.getByTestId("composer-quote-group");
		expect(group.querySelectorAll(".composer-quote")).toHaveLength(2);
		expect(view.getByTestId("composer-passage-quote")).toHaveTextContent(
			"A passage selected in the Document.",
		);
		expect(view.getByTestId("composer-board-quote")).toHaveTextContent(
			"Dinner, 19:30",
		);
		await fireEvent.click(
			within(view.getByTestId("composer-passage-quote")).getByRole("button", {
				name: "Remove the quoted passage",
			}),
		);
		expect(view.queryByTestId("composer-passage-quote")).toBeNull();
		expect(view.getByTestId("composer-board-quote")).toBeInTheDocument();
	});

	it("draws no passage or selection pill above the expanded desktop panel's composer", async () => {
		const view = renderQuotes(
			{
				docked: true,
				dockKind: "expanded",
				hasQueuedMessage: true,
				queuedMessagePreview: "The follow-up waiting behind this reply",
			},
			"conv-quote-docked-expanded",
		);
		await addQuote(
			view.conversationId,
			passage("A passage selected in the Document.", "Trip plan"),
		);
		await addQuote(view.conversationId, board("Dinner, 19:30"));

		// The field and the queue strip are untouched...
		expect(view.getByTestId("message-input")).toBeInTheDocument();
		expect(view.getByTestId("queued-message-banner")).toHaveTextContent(
			"The follow-up waiting behind this reply",
		);
		// ...and the panel's foot is the field and the send alone: the chat stays
		// behind it, so nothing is put on top of the composer.
		expect(view.queryByTestId("composer-quote-group")).toBeNull();
		expect(view.queryByTestId("composer-passage-quote")).toBeNull();
		expect(view.queryByTestId("composer-board-quote")).toBeNull();
		expect(view.container.querySelector(".composer-quote")).toBeNull();
	});

	it("keeps the kit's two-line clamp, centred quote icon and aligned X", () => {
		expect(rule(".composer-quote")).toMatch(/align-items:\s*center/);
		expect(rule(".composer-quote-text")).toMatch(/-webkit-line-clamp:\s*2/);
		expect(rule(".composer-quote-text")).toMatch(/\bmargin:\s*0/);
		expect(rule(".composer-quote-remove")).toMatch(/align-self:\s*center/);
	});

	it("wraps the pills side by side until they no longer fit", () => {
		const group = rule(".composer-quote-group");
		expect(group).toMatch(/display:\s*flex/);
		expect(group).toMatch(/flex-wrap:\s*wrap/);
		// Two capped pills fit across the 780px desktop composer (2 × 24rem +
		// the 6px gap = 774px) and one fills a phone's row; three wrap.
		expect(rule(".composer-quote-group > .composer-quote")).toMatch(
			/max-width:\s*min\(100%,\s*24rem\)/,
		);
	});
});
