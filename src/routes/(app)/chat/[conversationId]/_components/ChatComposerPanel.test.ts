// @vitest-environment jsdom
// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	idleReadAloudView,
	setReadAloudAvailable,
	setReadAloudView,
} from "$lib/stores/read-aloud";
import { MOTION_DURATION, MOTION_EASING } from "$lib/utils/motion";
import ChatComposerPanel from "./ChatComposerPanel.svelte";

beforeEach(() => {
	Object.defineProperty(window, "matchMedia", {
		writable: true,
		value: vi.fn().mockImplementation((query: string) => ({
			matches: false,
			media: query,
			onchange: null,
			addListener: vi.fn(),
			removeListener: vi.fn(),
			addEventListener: vi.fn(),
			removeEventListener: vi.fn(),
			dispatchEvent: vi.fn(),
		})),
	});
});

const stylesheet = readFileSync(
	resolve(__dirname, "ChatComposerPanel.svelte"),
	"utf8",
);

function renderComposerPanel(props: Record<string, unknown> = {}) {
	return render(ChatComposerPanel, {
		props: {
			onSend: vi.fn(),
			onQueue: vi.fn(),
			onStop: vi.fn(),
			onDraftChange: vi.fn(),
			onEditQueuedMessage: vi.fn(),
			onDeleteQueuedMessage: vi.fn(),
			onCompact: vi.fn(),
			disabled: false,
			isGenerating: false,
			hasQueuedMessage: false,
			queuedMessagePreview: "",
			maxLength: 12000,
			conversationId: "conv-1",
			contextStatus: null,
			draftText: "",
			draftAttachments: [],
			draftVersion: 0,
			totalCostUsd: 0,
			composerCommandRegistryEnabled: false,
			personalityProfiles: [],
			selectedPersonalityId: null,
			onPersonalityChange: vi.fn(),
			...props,
		},
	});
}

describe("ChatComposerPanel", () => {
	it("forwards explicit /new intent and its navigation veto", async () => {
		const onStop = vi.fn(async () => false as const);
		const view = renderComposerPanel({
			composerCommandRegistryEnabled: true,
			canStopStreaming: false,
			onStop,
		});
		const input = view.getByPlaceholderText("Type a message...");
		await fireEvent.input(input, { target: { value: "/new" } });
		await fireEvent.keyDown(input, { key: "Enter", shiftKey: false });
		await waitFor(() =>
			expect(onStop).toHaveBeenCalledExactlyOnceWith({ purpose: "navigate" }),
		);
	});

	it("does not expose the removed long-form research composer control", async () => {
		const { getByPlaceholderText, queryByRole } = renderComposerPanel({
			composerCommandRegistryEnabled: true,
		});
		const removedLabel = ["Deep", "Research"].join(" ");

		expect(queryByRole("button", { name: removedLabel })).toBeNull();

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "/removed-command" },
		});

		expect(queryByRole("option", { name: removedLabel })).toBeNull();
	});

	it("passes the Composer Command Registry feature flag into the composer", async () => {
		const { getByPlaceholderText, queryByRole, rerender } = renderComposerPanel(
			{
				composerCommandRegistryEnabled: false,
			},
		);

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "/" },
		});

		expect(queryByRole("listbox", { name: "Composer commands" })).toBeNull();

		await rerender({
			composerCommandRegistryEnabled: true,
		});
		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "/" },
		});

		expect(
			queryByRole("listbox", { name: "Composer commands" }),
		).not.toBeNull();
	});

	// Everyday redesign: the ring is a measurement, so it appears only once
	// there is context to measure — this hands it some.
	it("forwards restored linked sources and pending skill into the composer", () => {
		const { getByText, getByRole } = renderComposerPanel({
			composerCommandRegistryEnabled: true,
			draftLinkedSources: [
				{
					displayArtifactId: "display-wrapper",
					promptArtifactId: "prompt-wrapper",
					familyArtifactIds: ["display-wrapper", "prompt-wrapper"],
					name: "Wrapper source.md",
					type: "document",
				},
			],
			draftPendingSkill: {
				id: "skill-wrapper",
				ownership: "user",
				displayName: "Wrapper Skill",
			},
			draftVersion: 1,
		});

		expect(getByText("Wrapper source.md")).toBeInTheDocument();
		expect(getByText("Wrapper Skill")).toBeInTheDocument();
		expect(
			getByRole("button", {
				name: "Remove linked document Wrapper source.md",
			}),
		).toBeInTheDocument();
		expect(
			getByRole("button", { name: "Remove pending skill Wrapper Skill" }),
		).toBeInTheDocument();
	});

	it("forwards a restored draft and a chat switch into the composer", async () => {
		const { getByPlaceholderText, rerender } = renderComposerPanel();
		const input = getByPlaceholderText(
			"Type a message...",
		) as HTMLTextAreaElement;
		await fireEvent.input(input, { target: { value: "C typed" } });

		// A turn put its words back behind the ones typed since.
		await rerender({
			draftText: "C typed\n\nB queued",
			draftVersion: 5,
			draftTakeoverVersion: 5,
		});
		await waitFor(() => expect(input.value).toBe("C typed\n\nB queued"));

		// Another chat replaced this one.
		await rerender({
			conversationId: "conv-2",
			resetRequest: 1,
			draftText: "B's own draft",
			draftVersion: 9,
			draftTakeoverVersion: 0,
		});
		await waitFor(() => expect(input.value).toBe("B's own draft"));
	});

	it("sends normal chat payloads without removed research fields", async () => {
		const onSend = vi.fn();
		const removedDepthKey = ["deep", "Research", "Depth"].join("");
		const { getByPlaceholderText, getByRole } = renderComposerPanel({
			onSend,
		});

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Research battery recycling policy" },
		});
		await fireEvent.click(getByRole("button", { name: "Send message" }));

		expect(onSend).toHaveBeenCalledWith(
			expect.objectContaining({
				message: "Research battery recycling policy",
			}),
		);
		expect(onSend.mock.calls[0]?.[0]).not.toHaveProperty(removedDepthKey);
	});

	it("shows the drop target inside the composer box", () => {
		const { getByTestId } = renderComposerPanel({ dropState: "ready" });
		const target = getByTestId("drop-zone-overlay");
		expect(getByTestId("composer-box")).toContainElement(target);
		expect(target).toHaveTextContent("Drop to attach");
	});

	// "Ask me first": while Alfy waits for an answer the message box is off, and what it
	// holds is drawn at half strength (the mockup's `.composer:has(.waiting)`). Off is the
	// page's `disabled`; this prop is the look, and nothing else about the box. The
	// surface stays opaque (Ruling 42): a tall card opens at its top, so its last rows sit
	// under the floating composer, and a surface at half strength showed them through it,
	// text over text.
	it("dims what the composer holds while a question waits, and keeps its surface opaque", async () => {
		const { getByTestId, rerender } = renderComposerPanel({
			draftText: "Words typed meanwhile",
			draftVersion: 1,
		});
		const box = getByTestId("composer-box");
		const textarea = getByTestId("message-input") as HTMLTextAreaElement;
		expect(box).toContainElement(textarea);
		expect(box).not.toHaveAttribute("data-waiting-for-answer");

		await rerender({ waitingForAnswer: true, disabled: true });

		expect(box).toHaveAttribute("data-waiting-for-answer", "true");
		// Off, with the person's words still in it.
		expect(textarea).toBeDisabled();
		expect(textarea).toHaveValue("Words typed meanwhile");
		// jsdom applies no component CSS, so the stylesheet that the attribute selects
		// is the subject for the look.
		const WAITING = String.raw`\.composer-box\[data-waiting-for-answer\]`;
		const ruleOf = (selector: string) =>
			stylesheet.match(new RegExp(`${selector}\\s*\\{([\\s\\S]*?)\\}`))?.[1];
		// The box and its surface keep their opacity: no rule halves either.
		expect(ruleOf(WAITING) ?? "").not.toMatch(/opacity/);
		expect(stylesheet).not.toMatch(
			/:global\(\.message-composer\)\s*\{[^}]*opacity/,
		);
		// What the surface holds is at half strength, the queued-message strip aside.
		const held = ruleOf(
			String.raw`${WAITING} :global\(:is\(\.message-composer > :not\(\.queued-next, \.composer-input-surface\), \.composer-input-surface > \*\)\)`,
		);
		expect(held).toMatch(/opacity:\s*0\.5\s*;/);
		// The faces that are off carry their own dim; it is not taken twice.
		expect(
			ruleOf(
				String.raw`${WAITING} :global\(:is\(\.composer-toolbar \.chip:disabled, \.submit-action:disabled\)\)`,
			),
		).toMatch(/opacity:\s*1\s*;/);

		await rerender({ waitingForAnswer: false, disabled: false });

		expect(box).not.toHaveAttribute("data-waiting-for-answer");
		expect(textarea).not.toBeDisabled();
		expect(textarea).toHaveValue("Words typed meanwhile");
	});

	it("does not send from a disabled composer", async () => {
		const onSend = vi.fn();
		const { getByPlaceholderText, getByRole } = renderComposerPanel({
			disabled: true,
			onSend,
		});

		await fireEvent.input(getByPlaceholderText("Type a message..."), {
			target: { value: "Try to continue the sealed conversation" },
		});

		expect(getByRole("button", { name: "Send message" })).toBeDisabled();

		await fireEvent.keyDown(getByPlaceholderText("Type a message..."), {
			key: "Enter",
		});

		expect(onSend).not.toHaveBeenCalled();
	});
});

describe("ChatComposerPanel: the read-aloud player", () => {
	afterEach(() => {
		setReadAloudAvailable(false);
		setReadAloudView(idleReadAloudView);
	});

	const reading = {
		...idleReadAloudView,
		status: "playing" as const,
		messageId: "m1",
		segmentIds: ["m1"],
		count: 2,
		notches: [0, 0.5],
	};

	it("hushes the player while the command tray is open", async () => {
		setReadAloudAvailable(true);
		setReadAloudView(reading);
		const view = renderComposerPanel({ composerCommandRegistryEnabled: true });
		const slot = () =>
			view.container.querySelector(".read-aloud-slot") as HTMLElement;
		await waitFor(() => expect(slot().hasAttribute("data-open")).toBe(true));
		expect(slot().hasAttribute("data-hushed")).toBe(false);
		// The slot sits between the snippet above the box and the box.
		expect(
			slot().compareDocumentPosition(view.getByTestId("composer-box")) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		const input = view.getByPlaceholderText("Type a message...");
		await fireEvent.input(input, { target: { value: "/" } });
		await waitFor(() => expect(slot().hasAttribute("data-hushed")).toBe(true));
		await fireEvent.input(input, { target: { value: "" } });
		await waitFor(() => expect(slot().hasAttribute("data-hushed")).toBe(false));
	});

	it("draws the backdrop only while reading", async () => {
		setReadAloudAvailable(true);
		const view = renderComposerPanel();
		const shell = view.container.querySelector(
			".composer-shell",
		) as HTMLElement;
		expect(shell.hasAttribute("data-reading")).toBe(false);
		setReadAloudView(reading);
		await waitFor(() => expect(shell.hasAttribute("data-reading")).toBe(true));
		setReadAloudView(idleReadAloudView);
		await waitFor(() => expect(shell.hasAttribute("data-reading")).toBe(false));
		expect(stylesheet).toMatch(
			/\.composer-shell\[data-reading\]::before\s*\{[^}]*opacity:\s*1/,
		);
	});

	it("keeps the row's page-coloured backdrop on while the composer floats over the thread, edge to edge on a phone", () => {
		// The chips and the field draw soft fills: without a backdrop the thread shows in
		// the gaps and under them. Docked in the Document's panel it is not over a thread.
		expect(stylesheet).toMatch(
			/\.composer-layer:not\(\.composer-docked\) \.composer-shell::before\s*\{[^}]*opacity:\s*1/,
		);
		expect(stylesheet).toMatch(
			/\.composer-shell::before\s*\{[^}]*background:\s*linear-gradient\(to bottom, transparent 0, var\(--surface-page\) 20px\)/,
		);
		// The strip around the column is the layer's padding: on a phone the backdrop
		// covers it too.
		expect(stylesheet).toMatch(
			/@media \(max-width: 767px\)[\s\S]*\.composer-shell::before\s*\{[^}]*left:\s*calc\(-1 \* max\(0\.75rem, env\(safe-area-inset-left\)\)\)[^}]*right:\s*calc\(-1 \* max\(0\.75rem, env\(safe-area-inset-right\)\)\)/,
		);
	});

	it("has no player while read aloud is off", () => {
		const view = renderComposerPanel();
		expect(view.container.querySelector(".read-aloud-slot")).toBeNull();
	});
});

/**
 * Spec §2.11: one `MessageInput`, moved between the chat's foot and the
 * Document panel's foot, never remounted. The arrival in the panel belongs to
 * the panel's shape change (`DocumentWorkspace`'s `moveComposerFoot`); this is
 * the other half — coming home, it fades and rises into the chat instead of
 * popping there once the panel is gone, and a reader who asked for no motion
 * gets it at once. jsdom cannot measure the motion; the tokens and keyframes
 * are the contract a real browser then plays.
 */
describe("ChatComposerPanel: the one composer's two homes", () => {
	let animateSpy: ReturnType<typeof vi.fn>;

	beforeEach(() => {
		animateSpy = vi.fn(() => ({
			finished: Promise.resolve(),
			cancel: vi.fn(),
		}));
		HTMLElement.prototype.animate =
			animateSpy as unknown as typeof HTMLElement.prototype.animate;
	});

	it("fades and rises the composer back into the chat when the panel lets it go", async () => {
		const dock = document.createElement("div");
		document.body.append(dock);
		const view = renderComposerPanel({ dock, dockKind: "expanded" });
		await waitFor(() =>
			expect(dock.querySelector(".composer-layer")).not.toBeNull(),
		);
		// Arriving in the panel is the panel's own motion, never a second one here.
		expect(animateSpy).not.toHaveBeenCalled();

		await view.rerender({ dock: null, dockKind: null });
		await tick();
		expect(
			view.container.querySelector(".composer-layer"),
			"the composer did not come home",
		).not.toBeNull();
		expect(animateSpy).toHaveBeenCalledWith(
			[
				{ opacity: 0, transform: "translateY(8px)" },
				{ opacity: 1, transform: "translateY(0)" },
			],
			expect.objectContaining({
				duration: MOTION_DURATION.standard,
				easing: MOTION_EASING.out,
				fill: "none",
			}),
		);
		dock.remove();
	});

	it("brings it home at once for a reader who asked for no motion", async () => {
		Object.defineProperty(window, "matchMedia", {
			writable: true,
			value: vi.fn().mockImplementation((query: string) => ({
				matches: query.includes("prefers-reduced-motion"),
				media: query,
				onchange: null,
				addListener: vi.fn(),
				removeListener: vi.fn(),
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
				dispatchEvent: vi.fn(),
			})),
		});
		const dock = document.createElement("div");
		document.body.append(dock);
		const view = renderComposerPanel({ dock, dockKind: "phone" });
		await waitFor(() =>
			expect(dock.querySelector(".composer-layer")).not.toBeNull(),
		);

		await view.rerender({ dock: null, dockKind: null });
		await tick();
		expect(view.container.querySelector(".composer-layer")).not.toBeNull();
		expect(animateSpy).not.toHaveBeenCalled();
		dock.remove();
	});
});
