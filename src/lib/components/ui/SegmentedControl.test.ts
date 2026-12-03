// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import SegmentedControl from "./SegmentedControl.svelte";

const items = [
	{ id: "system", label: "System" },
	{ id: "light", label: "Light" },
	{ id: "dark", label: "Dark" },
] as const;

describe("SegmentedControl", () => {
	it("keeps a tab keyboard-operable and linked to its own panel", async () => {
		render(SegmentedControl, {
			props: {
				items: [
					{
						id: "preview",
						label: "Preview",
						controlId: "preview-tab",
						panelId: "preview-panel",
					},
					{
						id: "code",
						label: "Code",
						controlId: "code-tab",
						panelId: "code-panel",
					},
				],
				value: "preview",
				ariaLabel: "App",
				tabs: true,
				equal: true,
			},
		});
		const preview = screen.getByRole("tab", { name: "Preview" });
		const code = screen.getByRole("tab", { name: "Code" });
		expect(screen.getByRole("tablist")).toHaveClass("seg--equal");
		expect(preview).toHaveAttribute("aria-controls", "preview-panel");
		await fireEvent.keyDown(preview, { key: "ArrowRight" });
		expect(code).toHaveFocus();
		expect(code).toHaveAttribute("aria-selected", "true");
		expect(code).not.toHaveAttribute("aria-pressed");
	});
	it("has one tab stop and moves selection with wrapping arrow keys", async () => {
		render(SegmentedControl, {
			props: { items, value: "system", ariaLabel: "Appearance" },
		});
		const system = screen.getByRole("button", { name: "System" });
		const dark = screen.getByRole("button", { name: "Dark" });
		expect(system).toHaveAttribute("aria-pressed", "true");
		expect(system.tabIndex).toBe(0);
		expect(dark.tabIndex).toBe(-1);

		system.focus();
		await fireEvent.keyDown(system, { key: "ArrowLeft" });
		expect(dark).toHaveFocus();
		expect(system).toHaveAttribute("aria-pressed", "false");
		expect(dark).toHaveAttribute("aria-pressed", "true");
		expect(dark.tabIndex).toBe(0);
		expect(system.tabIndex).toBe(-1);

		await fireEvent.keyDown(dark, { key: "ArrowRight" });
		expect(system).toHaveFocus();
		expect(system).toHaveAttribute("aria-pressed", "true");
	});

	it("leaves an empty group without a focusable option", () => {
		render(SegmentedControl, {
			props: { items: [], value: "system", ariaLabel: "Appearance" },
		});
		expect(screen.queryByRole("button")).not.toBeInTheDocument();
	});
});
