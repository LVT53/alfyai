// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import { afterEach, expect, it, vi } from "vitest";
import ChangePopover from "./ChangePopover.svelte";

afterEach(() => vi.unstubAllGlobals());

it.each([1440, 390])(
	"shows the replaced words with a primary Undo at %ipx",
	async (width) => {
		vi.stubGlobal("innerWidth", width);
		const anchor = document.createElement("button");
		document.body.appendChild(anchor);
		try {
			render(ChangePopover, {
				props: {
					anchor,
					previous: "There are **limitted** seats.",
					current: "There are **limited** seats.",
					onClose: vi.fn(),
					onUndo: vi.fn(),
				},
			});
			const undo = await screen.findByRole("button", {
				name: "Undo this change",
			});
			expect(screen.getByText("“limitted”")).toBeInTheDocument();
			expect(undo).toHaveClass("btn-primary");
			expect(Boolean(undo.closest(".menu--sheet"))).toBe(width === 390);
		} finally {
			anchor.remove();
		}
	},
);
