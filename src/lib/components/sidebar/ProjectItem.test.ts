// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, it, vi } from "vitest";
import ProjectItem from "./ProjectItem.svelte";
import ProjectItemWrapper from "./ProjectItemWrapper.test.svelte";

const project = {
	id: "project-1",
	name: "House tasks",
	sortOrder: 0,
	hasInstructions: false,
	createdAt: 1,
	updatedAt: 1,
};

describe("ProjectItem", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("keeps project pinning out of the project menu", () => {
		render(ProjectItem, {
			project,
			menuOpen: true,
		});

		const menuActions = screen
			.getAllByRole("menuitem")
			.map((button) => button.textContent?.trim());
		expect(menuActions).toEqual(["New chat", "Rename", "Delete"]);
		expect(
			screen.queryByRole("menuitem", { name: "Pin to sidebar" }),
		).not.toBeInTheDocument();
	});

	it("lets the person include the project's chats in the deletion", async () => {
		const onDelete = vi.fn();
		render(ProjectItemWrapper, { project, chatCount: 2, onDelete });
		await fireEvent.click(
			screen.getByRole("button", { name: "Project options" }),
		);
		await fireEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
		const dialog = within(screen.getByRole("dialog"));
		expect(dialog.getByText("Its 2 chats move to Recent.")).toBeTruthy();
		expect(dialog.getByRole("button", { name: "Delete" })).toHaveClass(
			"btn-danger",
			"btn-solid",
		);
		const check = dialog.getByRole("checkbox", {
			name: "Also delete its 2 chats",
		});
		expect(check).not.toBeChecked();
		await fireEvent.click(check);
		await fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
		expect(onDelete).toHaveBeenCalledWith({
			id: "project-1",
			deleteChats: true,
		});
	});

	it("opens the project menu on right-click without toggling the folder", async () => {
		const onToggle = vi.fn();
		render(ProjectItemWrapper, {
			project,
			onToggle,
		});

		await fireEvent.contextMenu(screen.getByTestId("project-drop-target"), {
			clientX: 36,
			clientY: 52,
		});

		expect(onToggle).not.toHaveBeenCalled();
		expect(
			screen.getByRole("menuitem", { name: "Create chat in House tasks" }),
		).toBeInTheDocument();
	});

	it("opens the project from the menu's New chat item, with the composer meant to take focus", async () => {
		const onOpenProject = vi.fn();
		render(ProjectItem, {
			project,
			menuOpen: true,
			onOpenProject,
		});

		await fireEvent.click(
			screen.getByRole("menuitem", { name: "Create chat in House tasks" }),
		);

		expect(onOpenProject).toHaveBeenCalledWith({
			id: "project-1",
			focusComposer: true,
		});
	});

	it("opens the project from the row's hover button without asking for focus", async () => {
		const onOpenProject = vi.fn();
		render(ProjectItem, {
			project,
			onOpenProject,
		});

		await fireEvent.click(
			screen.getByRole("button", { name: "Open House tasks" }),
		);

		expect(onOpenProject).toHaveBeenCalledWith({ id: "project-1" });
	});

	it("leaves the row's own click to expanding and collapsing", async () => {
		// The project's name is the folder, not a door: Slice D's whole point is
		// that a name click cannot start a chat somewhere the user did not mean.
		const onToggle = vi.fn();
		const onOpenProject = vi.fn();
		render(ProjectItem, {
			project,
			expanded: false,
			onToggle,
			onOpenProject,
		});

		await fireEvent.click(screen.getByTestId("project-drop-target"));

		expect(onToggle).toHaveBeenCalledWith({ id: "project-1", expanded: true });
		expect(onOpenProject).not.toHaveBeenCalled();
	});
});
