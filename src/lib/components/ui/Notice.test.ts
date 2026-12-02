// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/svelte";
import { createRawSnippet } from "svelte";
import { expect, it } from "vitest";
import Notice from "./Notice.svelte";

const icon = createRawSnippet(() => ({ render: () => "<span>Icon</span>" }));

it("associates each notice with its own heading and explanation", () => {
	render(Notice, {
		icon,
		shape: "float",
		role: "status",
		title: "Update in progress",
		text: "Your reply will finish first.",
	});
	render(Notice, {
		icon,
		shape: "band",
		tone: "warning",
		role: "alert",
		title: "You have been signed out",
		text: "Sign in again to continue.",
	});

	const update = screen.getByRole("status", { name: "Update in progress" });
	const expired = screen.getByRole("alert", {
		name: "You have been signed out",
	});
	expect(update).toHaveAccessibleDescription("Your reply will finish first.");
	expect(expired).toHaveAccessibleDescription("Sign in again to continue.");
	expect(within(update).getByText("Icon").parentElement).toHaveAttribute(
		"aria-hidden",
		"true",
	);
});
