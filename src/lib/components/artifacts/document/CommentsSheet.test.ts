// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import CommentsSheet from "./CommentsSheet.svelte";

it("opens a Notes dialog with the grouped list", async () => {
	render(CommentsSheet, {
		comments: [],
		blocks: [],
		tabs: [],
		activeTabId: "",
		onEdit: vi.fn(),
		onDelete: vi.fn(),
		onClose: vi.fn(),
	});
	expect(await screen.findByRole("dialog", { name: "Notes" })).toBeVisible();
	expect(screen.getByText("No notes yet.")).toBeVisible();
});
