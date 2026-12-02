// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import PageSwitcher from "./PageSwitcher.svelte";

const linkTabs = [
	{ id: "profile", label: "Profile", href: "/settings" },
	{
		id: "connections",
		label: "Connections",
		href: "/settings?section=connections",
	},
];
const buttonTabs = linkTabs.map(({ href: _href, ...tab }) => tab);

const tabNamed = (name: string) => screen.getByRole("tab", { name });

describe("PageSwitcher", () => {
	it("calls onChange with the id of the tab that was pressed, whether a tab is a link or a button", async () => {
		const onChange = vi.fn();
		const { unmount } = render(PageSwitcher, {
			items: linkTabs,
			activeId: "profile",
			ariaLabel: "Settings",
			onChange,
		});
		await fireEvent.click(tabNamed("Connections"));
		expect(onChange).toHaveBeenLastCalledWith("connections");
		unmount();

		render(PageSwitcher, {
			items: buttonTabs,
			activeId: "connections",
			ariaLabel: "Settings",
			onChange,
		});
		await fireEvent.click(tabNamed("Profile"));
		expect(onChange).toHaveBeenLastCalledWith("profile");
	});

	it("marks the active tab selected", () => {
		render(PageSwitcher, {
			items: linkTabs,
			activeId: "connections",
			ariaLabel: "Settings",
		});

		expect(tabNamed("Connections")).toHaveAttribute("aria-selected", "true");
		expect(tabNamed("Profile")).toHaveAttribute("aria-selected", "false");
	});
});
