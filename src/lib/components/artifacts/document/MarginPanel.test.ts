// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import { parseDocument } from "$lib/shared/artifact-document/blocks";
import MarginPanel from "./MarginPanel.svelte";

const blocks = parseDocument("<!--b:p1-->\nBook the flight first.", {
	mint: false,
}).blocks;

function note(overrides: Partial<ArtifactComment> = {}): ArtifactComment {
	return {
		id: "note",
		artifactId: "doc",
		parentId: null,
		anchor: {
			kind: "text",
			blockId: "p1",
			quote: "flight",
			prefix: "Book the ",
			suffix: " first.",
		},
		author: "user",
		body: "Choose an early flight.",
		status: "resolved",
		createdAt: 1,
		replies: [],
		...overrides,
	};
}

describe("Document Notes", () => {
	it("displays resolved notes and old replies, with orphaned notes last", () => {
		const orphan = note({ id: "orphan", body: "Text removed", anchor: null });
		const old = note({
			replies: [
				note({
					id: "old-reply",
					parentId: "note",
					author: "alfy",
					body: "[[alfy:done]]",
					anchor: null,
				}),
			],
		});
		render(MarginPanel, {
			comments: [orphan, old],
			blocks,
			tabs: [],
			activeTabId: "",
			onEdit: vi.fn(),
			onDelete: vi.fn(),
		});
		const cards = screen.getAllByTestId("document-note");
		expect(cards[0]).toHaveTextContent("Choose an early flight.");
		expect(cards[0]).toHaveTextContent("Alfy, earlier:");
		expect(cards[0]).toHaveTextContent("Done.");
		expect(cards[1]).toHaveTextContent("Text removed");
		expect(cards[1]).toHaveTextContent("The text this note was on is gone.");
		expect(
			within(cards[0]).getAllByRole("button", { name: "Edit note" }),
		).toHaveLength(1);
		expect(screen.queryByRole("button", { name: "Reply" })).toBeNull();
	});

	it("keeps the edit draft open if saving fails and sends the note's own id", async () => {
		const onEdit = vi.fn().mockRejectedValue(new Error("network"));
		render(MarginPanel, {
			comments: [note()],
			blocks,
			tabs: [],
			activeTabId: "",
			onEdit,
			onDelete: vi.fn(),
		});
		await fireEvent.click(screen.getByRole("button", { name: "Edit note" }));
		const field = screen.getByRole("textbox", { name: "Edit note" });
		await fireEvent.input(field, { target: { value: "Leave later." } });
		await fireEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(onEdit).toHaveBeenCalledWith("note", "Leave later.");
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Couldn't save the note.",
		);
		expect(field).toHaveValue("Leave later.");
	});
});
