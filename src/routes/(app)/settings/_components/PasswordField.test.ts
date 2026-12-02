// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import PasswordField from "./PasswordField.svelte";

it("tabs to the eye and announces whether the password is visible", async () => {
	const user = userEvent.setup();
	render(PasswordField, {
		id: "password",
		label: "Password",
		value: "secret",
		shown: false,
	});

	const password = screen.getByLabelText("Password");
	const eye = screen.getByRole("button", { name: "Show password" });
	await user.tab();
	expect(password).toHaveFocus();
	await user.tab();
	expect(eye).toHaveFocus();
	expect(eye).toHaveAttribute("aria-pressed", "false");

	await user.keyboard("[Space]");
	expect(eye).toHaveAttribute("aria-pressed", "true");
	expect(eye).toHaveAccessibleName("Show password");
	expect(eye).toHaveAttribute("title", "Hide password");
	expect(password).toHaveAttribute("type", "text");
	expect(password).toHaveValue("secret");
});
