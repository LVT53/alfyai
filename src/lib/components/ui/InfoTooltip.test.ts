// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it } from "vitest";
import InfoTooltip from "./InfoTooltip.svelte";

function renderTooltip(overrides = {}) {
	return render(InfoTooltip, {
		props: {
			text: "This is what AlfyAI reads to personalize replies.",
			...overrides,
		},
	});
}

describe("InfoTooltip", () => {
	it("hides the tooltip content until the trigger is interacted with", () => {
		renderTooltip();

		expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
	});

	it("shows the tooltip on hover and hides it on mouse leave", async () => {
		renderTooltip();
		const trigger = screen.getByRole("button");

		// jsdom does not expose PointerEvent on all supported versions.
		const hover = new Event("pointerenter");
		Object.defineProperty(hover, "pointerType", { value: "mouse" });
		expect(trigger.parentElement).not.toBeNull();
		if (trigger.parentElement) await fireEvent(trigger.parentElement, hover);
		expect(screen.getByRole("tooltip")).toHaveTextContent(
			"This is what AlfyAI reads to personalize replies.",
		);
		expect(trigger).toHaveAttribute(
			"aria-describedby",
			screen.getByRole("tooltip").id,
		);

		if (trigger.parentElement)
			await fireEvent.pointerLeave(trigger.parentElement);
		expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
	});

	it("shows the tooltip on keyboard focus and dismisses on blur", async () => {
		renderTooltip();
		const trigger = screen.getByRole("button");

		await fireEvent.focus(trigger);
		expect(screen.getByRole("tooltip")).toBeInTheDocument();

		await fireEvent.blur(trigger);
		expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
	});

	it("dismisses the tooltip when Escape is pressed", async () => {
		renderTooltip();
		const trigger = screen.getByRole("button");

		await fireEvent.focus(trigger);
		expect(screen.getByRole("tooltip")).toBeInTheDocument();

		await fireEvent.keyDown(trigger, { key: "Escape" });
		expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
	});

	it("toggles the hint on taps and dismisses it on another tap", async () => {
		renderTooltip();
		const trigger = screen.getByRole("button");

		await fireEvent.pointerDown(trigger, { pointerType: "touch" });
		await fireEvent.click(trigger);
		expect(screen.getByRole("tooltip")).toBeInTheDocument();

		await fireEvent.pointerDown(trigger, { pointerType: "touch" });
		await fireEvent.click(trigger);
		expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
	});

	it("shows on keyboard focus after a touch tap that did not focus it", async () => {
		renderTooltip();
		const trigger = screen.getByRole("button");
		await fireEvent.pointerDown(trigger, { pointerType: "touch" });
		await fireEvent.click(trigger);
		await fireEvent.keyDown(trigger, { key: "Escape" });

		await fireEvent.focus(trigger);
		expect(screen.getByRole("tooltip")).toBeInTheDocument();
	});

	it("uses the label prop as the accessible name when provided", () => {
		renderTooltip({ label: "About this summary" });

		expect(
			screen.getByRole("button", { name: "About this summary" }),
		).toBeInTheDocument();
	});

	it("falls back to the text as the accessible name without a label", () => {
		renderTooltip();

		expect(
			screen.getByRole("button", {
				name: "This is what AlfyAI reads to personalize replies.",
			}),
		).toBeInTheDocument();
	});
});
