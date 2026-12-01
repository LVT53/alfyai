// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import PrivacyActionModal from "./PrivacyActionModal.svelte";

describe("PrivacyActionModal", () => {
	it("requires a password before confirming an archive download", async () => {
		const onConfirm = vi.fn();

		render(PrivacyActionModal, {
			action: "archive",
			password: "",
			showPassword: false,
			onConfirm,
			onCancel: vi.fn(),
		});

		expect(
			screen.getByRole("heading", { name: "Download my data" }),
		).toBeInTheDocument();
		const confirmButton = screen.getByRole("button", {
			name: "Download my data",
		});
		expect(confirmButton).toBeDisabled();

		await fireEvent.input(screen.getByLabelText("Password"), {
			target: { value: "pw" },
		});
		await fireEvent.click(confirmButton);

		expect(onConfirm).toHaveBeenCalledOnce();
	});

	it("cancels on Enter when Cancel has focus", async () => {
		const user = userEvent.setup();
		const onConfirm = vi.fn();
		const onCancel = vi.fn();

		render(PrivacyActionModal, {
			action: "deleteAccount",
			password: "pw",
			showPassword: false,
			onConfirm,
			onCancel,
		});

		const cancel = screen.getByRole("button", { name: "Cancel" });
		cancel.focus();
		await user.keyboard("{Enter}");

		expect(onConfirm).not.toHaveBeenCalled();
		expect(onCancel).toHaveBeenCalledOnce();
	});

	it("submits from the password and lets Download and Escape keep their own actions", async () => {
		const user = userEvent.setup();
		const onConfirm = vi.fn();
		const onCancel = vi.fn();
		const onDownloadArchive = vi.fn();

		render(PrivacyActionModal, {
			action: "clearMemory",
			password: "pw",
			showPassword: false,
			onConfirm,
			onCancel,
			onDownloadArchive,
		});

		screen.getByRole("button", { name: "Download my data" }).focus();
		await user.keyboard("{Enter}");
		expect(onDownloadArchive).toHaveBeenCalledOnce();
		expect(onConfirm).not.toHaveBeenCalled();

		screen.getByLabelText("Password").focus();
		await user.keyboard("{Escape}");
		expect(onCancel).toHaveBeenCalledOnce();
		expect(onConfirm).not.toHaveBeenCalled();

		await user.keyboard("{Enter}");
		expect(onConfirm).toHaveBeenCalledOnce();
	});

	it("offers data download before destructive confirmation without blocking deletion", async () => {
		const onConfirm = vi.fn();
		const onDownloadArchive = vi.fn();

		render(PrivacyActionModal, {
			action: "deleteAccount",
			password: "pw",
			showPassword: false,
			onConfirm,
			onCancel: vi.fn(),
			onDownloadArchive,
		});

		await fireEvent.click(
			screen.getByRole("button", { name: "Download my data" }),
		);
		expect(onDownloadArchive).toHaveBeenCalledOnce();

		await fireEvent.click(
			screen.getByRole("button", { name: "Delete account" }),
		);
		expect(onConfirm).toHaveBeenCalledOnce();
	});
});
