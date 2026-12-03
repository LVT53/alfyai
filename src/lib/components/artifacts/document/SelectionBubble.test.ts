// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import SelectionBubble from "./SelectionBubble.svelte";

/**
 * `$lib/utils/viewport.svelte.ts`'s own `isPhoneViewport`/`watchPhoneViewport`
 * bucket on `window.innerWidth` (phone: < 640px), never `matchMedia` — this
 * stubs the actual signal they read, restored after every test.
 */
function stubViewport(isPhone: boolean): void {
	Object.defineProperty(window, "innerWidth", {
		writable: true,
		configurable: true,
		value: isPhone ? 390 : 1440,
	});
}

const ORIGINAL_INNER_WIDTH = window.innerWidth;

describe("SelectionBubble", () => {
	afterEach(() => {
		cleanup();
		Object.defineProperty(window, "innerWidth", {
			writable: true,
			configurable: true,
			value: ORIGINAL_INNER_WIDTH,
		});
	});

	it("shows Ask Alfy and Comment when a selection is active", () => {
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 10, y: 20 },
			quote: "Two adults; museums in the morning.",
			onSubmit: vi.fn(),
			onAskAlfy: vi.fn(),
			onDismiss: vi.fn(),
		});
		expect(
			screen.getByRole("button", { name: "Ask Alfy" }),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Comment" })).toBeInTheDocument();
	});

	it("without the chat composer, offers Comment and Read from here", async () => {
		stubViewport(false);
		const onReadFromHere = vi.fn();
		render(SelectionBubble, {
			position: { x: 10, y: 20 },
			quote: "Two adults; museums in the morning.",
			onSubmit: vi.fn(),
			onDismiss: vi.fn(),
			onReadFromHere,
		});
		expect(screen.queryByRole("button", { name: "Ask Alfy" })).toBeNull();
		expect(screen.getByRole("button", { name: "Comment" })).toBeVisible();
		await fireEvent.click(
			screen.getByRole("button", { name: "Read from here" }),
		);
		expect(onReadFromHere).toHaveBeenCalledOnce();
	});

	it("the pill is a toolbar named Selection", () => {
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 10, y: 20 },
			quote: "Hello",
			onSubmit: vi.fn(),
			onDismiss: vi.fn(),
		});
		expect(
			screen.getByRole("toolbar", { name: "Selection" }),
		).toBeInTheDocument();
	});

	// Review 2.5 (rd/review-2-5.md:198-207): the pill itself was unreachable
	// by keyboard at all (covered by `document-editor.test.ts`'s own Tab
	// interception test, since that half is a ProseMirror concern this
	// Tiptap-free component has no part in) — this covers what happens once
	// focus IS inside it: arrow keys rove between its own buttons instead of
	// leaving the browser to Tab through them one at a time.
	it("ArrowRight/ArrowLeft rove focus between the toolbar's own buttons, wrapping both ways", async () => {
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 10, y: 20 },
			quote: "Hello",
			onSubmit: vi.fn(),
			onAskAlfy: vi.fn(),
			onDismiss: vi.fn(),
		});
		const askButton = screen.getByRole("button", { name: "Ask Alfy" });
		const commentButton = screen.getByRole("button", { name: "Comment" });
		askButton.focus();
		expect(askButton).toHaveFocus();

		await fireEvent.keyDown(askButton, { key: "ArrowRight" });
		expect(commentButton).toHaveFocus();

		// Wraps past the last button back to the first.
		await fireEvent.keyDown(commentButton, { key: "ArrowRight" });
		expect(askButton).toHaveFocus();

		// Wraps the other way past the first button back to the last.
		await fireEvent.keyDown(askButton, { key: "ArrowLeft" });
		expect(commentButton).toHaveFocus();
	});

	it("the same roving focus works in the phone docked bar", async () => {
		stubViewport(true);
		render(SelectionBubble, {
			position: { x: 10, y: 20 },
			quote: "Hello",
			onSubmit: vi.fn(),
			onAskAlfy: vi.fn(),
			onDismiss: vi.fn(),
		});
		const askButton = screen.getByRole("button", { name: "Ask Alfy" });
		const commentButton = screen.getByRole("button", { name: "Comment" });
		askButton.focus();

		await fireEvent.keyDown(askButton, { key: "ArrowRight" });
		expect(commentButton).toHaveFocus();
	});

	it("Comment opens an empty composer with the mention hint, no @Alfy prefill", async () => {
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "Book the flight",
			onSubmit: vi.fn(),
			onDismiss: vi.fn(),
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		const textbox = screen.getByRole("textbox") as HTMLTextAreaElement;
		expect(textbox.value).toBe("");
		expect(
			screen.getByText("Mention @Alfy to get an answer and an edit."),
		).toBeInTheDocument();
	});

	it("Ask Alfy asks the chat composer without opening the comment box", async () => {
		stubViewport(false);
		const onAskAlfy = vi.fn();
		const onSubmit = vi.fn();
		render(SelectionBubble, {
			position: { x: 10, y: 20 },
			quote: "Two adults; museums in the morning.",
			onSubmit,
			onDismiss: vi.fn(),
			onAskAlfy,
		});
		await fireEvent.click(screen.getByRole("button", { name: "Ask Alfy" }));
		expect(onAskAlfy).toHaveBeenCalledOnce();
		expect(onSubmit).not.toHaveBeenCalled();
		expect(screen.queryByRole("textbox")).toBeNull();
	});

	it("submitting Comment mode without @Alfy posts the text as-is", async () => {
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "Book the flight",
			onSubmit,
			onDismiss: vi.fn(),
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		await fireEvent.input(screen.getByRole("textbox"), {
			target: { value: "Too early?" },
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		expect(onSubmit).toHaveBeenCalledWith("Too early?", expect.anything());
	});

	it("typing @Alfy in Comment mode turns the send button into Ask Alfy (the @Alfy switch)", async () => {
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "Book the flight",
			onSubmit: vi.fn(),
			onDismiss: vi.fn(),
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		expect(
			screen.queryByRole("button", { name: "Ask Alfy" }),
		).not.toBeInTheDocument();
		await fireEvent.input(screen.getByRole("textbox"), {
			target: { value: "@Alfy tighten this up" },
		});
		expect(
			screen.getByRole("button", { name: "Ask Alfy" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("button", { name: "Comment" }),
		).not.toBeInTheDocument();
	});

	it("Cancel dismisses without posting", async () => {
		const onSubmit = vi.fn();
		const onDismiss = vi.fn();
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "x",
			onSubmit,
			onDismiss,
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onSubmit).not.toHaveBeenCalled();
		expect(onDismiss).toHaveBeenCalled();
	});

	it("Escape in the composer dismisses without posting", async () => {
		const onSubmit = vi.fn();
		const onDismiss = vi.fn();
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "x",
			onSubmit,
			onDismiss,
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		await fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
		expect(onSubmit).not.toHaveBeenCalled();
		expect(onDismiss).toHaveBeenCalled();
	});

	it("Escape from the Cancel button dismisses the composer too", async () => {
		const onSubmit = vi.fn();
		const onDismiss = vi.fn();
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "x",
			onSubmit,
			onDismiss,
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		const cancelButton = screen.getByRole("button", { name: "Cancel" });
		cancelButton.focus();
		await fireEvent.keyDown(cancelButton, { key: "Escape" });
		expect(onSubmit).not.toHaveBeenCalled();
		expect(onDismiss).toHaveBeenCalled();
	});

	it("Cmd/Ctrl+Enter submits from the composer", async () => {
		const onSubmit = vi.fn().mockResolvedValue(undefined);
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "x",
			onSubmit,
			onDismiss: vi.fn(),
		});
		await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
		await fireEvent.input(screen.getByRole("textbox"), {
			target: { value: "Quick note" },
		});
		await fireEvent.keyDown(screen.getByRole("textbox"), {
			key: "Enter",
			ctrlKey: true,
		});
		expect(onSubmit).toHaveBeenCalledWith("Quick note", expect.anything());
	});

	it("Escape dismisses the resting pill even when focus never moved into it (redesign §4.4)", async () => {
		const onDismiss = vi.fn();
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 0, y: 0 },
			quote: "x",
			onSubmit: vi.fn(),
			onDismiss,
		});
		// The pill's own buttons are never auto-focused — this dispatches from
		// `document`, exactly as it would with focus still in the editor.
		await fireEvent.keyDown(document, { key: "Escape" });
		expect(onDismiss).toHaveBeenCalledOnce();
	});

	it("positions the resting pill at the given coordinates", () => {
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 42, y: 84 },
			quote: "x",
			onSubmit: vi.fn(),
			onDismiss: vi.fn(),
		});
		const bubble = screen.getByTestId("selection-bubble");
		expect(bubble.style.left).toBe("42px");
		expect(bubble.style.top).toBe("84px");
	});

	it("flips its anchor transform below the selection when placement is 'below'", () => {
		stubViewport(false);
		render(SelectionBubble, {
			position: { x: 42, y: 84, placement: "below" },
			quote: "x",
			onSubmit: vi.fn(),
			onDismiss: vi.fn(),
		});
		expect(screen.getByTestId("selection-bubble").style.transform).toBe(
			"translate(-50%, 0%)",
		);
	});

	describe("on a phone viewport", () => {
		it("shows a docked bar instead of the floating pill", () => {
			stubViewport(true);
			render(SelectionBubble, {
				position: { x: 10, y: 20 },
				quote: "x",
				onSubmit: vi.fn(),
				onAskAlfy: vi.fn(),
				onDismiss: vi.fn(),
			});
			const bar = screen.getByTestId("selection-bubble");
			expect(bar.className).toContain("selection-docked-bar");
			expect(
				screen.getByRole("button", { name: "Ask Alfy" }),
			).toBeInTheDocument();
		});

		it("opens the composer in a sheet, and still submits correctly", async () => {
			const onSubmit = vi.fn().mockResolvedValue(undefined);
			stubViewport(true);
			render(SelectionBubble, {
				position: { x: 10, y: 20 },
				quote: "Book the flight",
				onSubmit,
				onDismiss: vi.fn(),
			});
			await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
			await waitFor(() => {
				expect(screen.getByRole("textbox")).toBeInTheDocument();
			});
			await fireEvent.input(screen.getByRole("textbox"), {
				target: { value: "Too early?" },
			});
			await fireEvent.click(screen.getByRole("button", { name: "Comment" }));
			// A phone sheet has nothing on-screen to "travel" from.
			expect(onSubmit).toHaveBeenCalledWith("Too early?", null);
		});
	});
});
