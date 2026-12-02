// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, it } from "vitest";
import ContextUsageRing from "./ContextUsageRing.svelte";

it("keeps the card closed for hover and focus, and returns focus on Escape", async () => {
	render(ContextUsageRing);
	const ring = screen.getByTestId("context-usage-ring");
	await fireEvent.mouseEnter(ring);
	ring.focus();
	expect(screen.queryByTestId("context-usage-popover")).toBeNull();
	expect(ring).toHaveAttribute("title", "Room used is unavailable");

	await fireEvent.click(ring);
	expect(screen.getByRole("dialog", { name: "Room used" })).toBeVisible();
	await fireEvent.keyDown(ring, { key: "Escape" });
	expect(ring).toHaveAttribute("aria-expanded", "false");
	expect(ring).toHaveFocus();
});
