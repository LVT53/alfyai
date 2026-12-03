// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import CanvasBanners from "./CanvasBanners.svelte";

it("keeps the save conflict notice when the merge summary moves to the Changes bar", () => {
	render(CanvasBanners, {
		banner: "conflict",
		droppedCount: 0,
		onretry: vi.fn(),
		onreload: vi.fn(),
		ondismiss: vi.fn(),
	});
	expect(screen.getByTestId("canvas-conflict")).toBeInTheDocument();
});
