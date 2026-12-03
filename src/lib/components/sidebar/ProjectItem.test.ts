// @vitest-environment jsdom
// @always-run: reads 90-chrome.css, ProjectItem.svelte, ProjectItemWrapper.test.svelte to check stylesheet rules
import { readFileSync } from "node:fs";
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

	describe("the chat count", () => {
		const slotOf = () =>
			screen.getByRole("button", { name: "Project options" }).parentElement;

		it("sits in the options button's slot at the row's right edge, in the number's short form", () => {
			render(ProjectItem, { project, chatCount: 1200 });

			const count = screen.getByTestId("project-chat-count-project-1");
			expect(count).toHaveTextContent("999+");
			expect(count).toHaveAttribute("title", "1200 chats in this project");
			// One slot, the dots last: the count shows at rest and gives way to the
			// dots on hover, focus and while the menu is open (the style block).
			expect(count.parentElement).toBe(slotOf());
			expect(slotOf()).toHaveClass("project-menu-slot");
			expect(slotOf()?.lastElementChild).toBe(
				screen.getByRole("button", { name: "Project options" }),
			);
			// The slot is the last thing in the row's actions: nothing sits to its
			// right, so the count is at the very edge.
			expect(slotOf()?.parentElement?.lastElementChild).toBe(slotOf());
		});

		it("is not drawn for a project with no chats, or while the name is edited", async () => {
			const { rerender } = render(ProjectItemWrapper, {
				project,
				chatCount: 0,
			});
			expect(
				screen.queryByTestId("project-chat-count-project-1"),
			).not.toBeInTheDocument();

			await rerender({ project, chatCount: 4 });
			expect(
				screen.getByTestId("project-chat-count-project-1"),
			).toHaveTextContent("4");

			await fireEvent.click(
				screen.getByRole("button", { name: "Project options" }),
			);
			await fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
			expect(
				screen.queryByTestId("project-chat-count-project-1"),
			).not.toBeInTheDocument();
		});

		it("marks its slot while the menu is open, so the count stays out of the open button's way", async () => {
			const { rerender } = render(ProjectItem, {
				project,
				chatCount: 2,
				menuOpen: false,
			});
			expect(slotOf()).not.toHaveClass("project-menu-slot-open");
			await rerender({ project, chatCount: 2, menuOpen: true });
			expect(slotOf()).toHaveClass("project-menu-slot-open");
		});

		it("keeps the pre-refresh rule in the style block: hidden on hover, focus and while open, beside the kit's own breakpoint", () => {
			// jsdom paints no component styles, so the stylesheet is read as written.
			const source = readFileSync(
				"src/lib/components/sidebar/ProjectItem.svelte",
				"utf8",
			);
			const style = source.slice(source.indexOf("<style>"));
			// The kit's hover breakpoint (`kit/90-chrome.css`, `.sb-row-action`): where
			// the buttons are hidden at rest, the count takes their place.
			expect(style).toContain(
				"@media (width >= 640px) and (hover: hover) and (pointer: fine)",
			);
			expect(style).toMatch(/\.project-menu-slot\s*\{[^}]*display:\s*grid/);
			expect(style).toMatch(
				/\.project-menu-slot-open \.sb-project-count,\s*\.sb-row:is\(:hover, :focus-within\) \.sb-project-count\s*\{[^}]*visibility:\s*hidden/,
			);
			// Everywhere else the slot dissolves (the phone keeps the count before the buttons).
			expect(style).toMatch(
				/^\t\.project-menu-slot\s*\{[^}]*display:\s*contents/m,
			);
		});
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
