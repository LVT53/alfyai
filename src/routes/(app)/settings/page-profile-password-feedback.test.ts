// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "$lib/client/api/http";
import type { ModelId } from "$lib/model-types";
import { clearToasts, toasts } from "$lib/stores/toast";
import SettingsPage from "./+page.svelte";
import type { PageData, PageProps } from "./$types";

vi.mock("$app/navigation", () => ({
	onNavigate: vi.fn(),
	afterNavigate: vi.fn(),
	goto: vi.fn(),
	invalidate: vi.fn(),
}));

vi.mock("$lib/client/api/admin", () => ({
	fetchAdminUsers: vi.fn().mockResolvedValue([]),
	fetchPublicPersonalityProfiles: vi.fn().mockResolvedValue([]),
}));

vi.mock("$lib/client/api/settings", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("$lib/client/api/settings")>();
	return {
		...actual,
		fetchAnalytics: vi.fn().mockResolvedValue(null),
		updateUserPreferences: vi.fn().mockResolvedValue(undefined),
		updateProfile: vi.fn(),
		updatePassword: vi.fn(),
	};
});

vi.mock("$lib/client/api/connections", () => ({
	fetchConnections: vi.fn().mockResolvedValue([]),
	updateConnection: vi.fn(),
	disconnectConnection: vi.fn(),
}));

import { updatePassword, updateProfile } from "$lib/client/api/settings";

const mockUpdateProfile = updateProfile as ReturnType<typeof vi.fn>;
const mockUpdatePassword = updatePassword as ReturnType<typeof vi.fn>;

const pageData = {
	userSettings: {
		id: "user-1",
		email: "user@example.com",
		name: "User",
		role: "user" as const,
		preferences: {
			preferredModel: null,
			effectiveModel: "model1" as ModelId,
			systemDefaultModel: "model1" as ModelId,
			theme: "system" as const,
			titleLanguage: "auto" as const,
			uiLanguage: "en" as const,
			preferredPersonalityId: null,
		},
		profilePicture: null,
	},
	availableModels: [{ id: "model1" as ModelId, displayName: "Model 1" }],
	composerCommandRegistryEnabled: false,
};

function renderSettingsPage() {
	return render(SettingsPage, {
		data: pageData as unknown as PageData,
		params: {},
		form: null,
	} as unknown as PageProps);
}

async function openSheet(name: "Change email" | "Change password") {
	await fireEvent.click(screen.getByRole("button", { name }));
	return within(screen.getByRole("dialog", { name }));
}

async function changeName(value: string) {
	const input = screen.getByRole("textbox", { name: "Display Name" });
	await fireEvent.input(input, { target: { value } });
	await fireEvent.blur(input);
	return input;
}

describe("Settings Account", () => {
	beforeEach(() => {
		vi.stubGlobal("matchMedia", (query: string) => ({
			matches: query === "(prefers-reduced-motion: reduce)",
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
		}));
		vi.clearAllMocks();
		mockUpdateProfile.mockReset();
		mockUpdatePassword.mockReset();
		clearToasts();
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		clearToasts();
	});

	it("saves only the name on blur and reports Saved without a toast", async () => {
		mockUpdateProfile.mockResolvedValue({
			name: "Ada",
			email: "concurrently-changed@example.com",
		});
		renderSettingsPage();

		const name = await changeName(" Ada ");

		await waitFor(() => expect(name).toHaveValue("Ada"));
		expect(mockUpdateProfile).toHaveBeenCalledExactlyOnceWith({ name: "Ada" });
		expect(screen.getByTestId("account-name-status")).toHaveTextContent(
			"Saved",
		);
		expect(screen.getByText("user@example.com")).toBeInTheDocument();
		expect(mockUpdatePassword).not.toHaveBeenCalled();
		expect(get(toasts)).toHaveLength(0);
	});

	it("skips unchanged names and can retry a failed blur", async () => {
		mockUpdateProfile
			.mockRejectedValueOnce(new Error("Connection lost"))
			.mockResolvedValueOnce({ name: "Ada", email: "user@example.com" });
		renderSettingsPage();

		await changeName(" User ");
		expect(mockUpdateProfile).not.toHaveBeenCalled();

		const name = await changeName("Ada");
		expect(await screen.findByText("Connection lost")).toBeInTheDocument();
		expect(name).toHaveValue("Ada");
		await fireEvent.blur(name);
		await waitFor(() =>
			expect(screen.getByTestId("account-name-status")).toHaveTextContent(
				"Saved",
			),
		);
	});

	it("asks for the password only when the email changes", async () => {
		mockUpdateProfile.mockResolvedValue({
			name: "concurrently-changed",
			email: "new@example.com",
		});
		renderSettingsPage();
		const sheet = await openSheet("Change email");
		const email = sheet.getByRole("textbox", { name: "Email Address" });

		await fireEvent.input(email, { target: { value: "USER@Example.com" } });
		expect(sheet.queryByLabelText("Current password")).toBeNull();

		await fireEvent.input(email, { target: { value: "New@example.com" } });
		await fireEvent.click(sheet.getByRole("button", { name: "Save email" }));
		expect(mockUpdateProfile).not.toHaveBeenCalled();
		expect(sheet.getByRole("alert")).toHaveTextContent(
			"Enter your current password",
		);

		await fireEvent.input(sheet.getByLabelText("Current password"), {
			target: { value: "old-password" },
		});
		await fireEvent.click(sheet.getByRole("button", { name: "Save email" }));

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(mockUpdateProfile).toHaveBeenCalledExactlyOnceWith({
			email: "New@example.com",
			currentPassword: "old-password",
		});
		expect(screen.getByText("new@example.com")).toBeInTheDocument();
		expect(screen.getByRole("textbox", { name: "Display Name" })).toHaveValue(
			"User",
		);
		expect(mockUpdatePassword).not.toHaveBeenCalled();
	});

	it("changes only the password and reports the sign-out", async () => {
		mockUpdatePassword.mockResolvedValue({ signedOutOtherDevices: 2 });
		renderSettingsPage();
		const sheet = await openSheet("Change password");
		for (const [label, value] of [
			["Current password", "old-password"],
			["New password", "new-password-123"],
			["Confirm new password", "new-password-123"],
		] as const) {
			await fireEvent.input(sheet.getByLabelText(label, { exact: true }), {
				target: { value },
			});
		}
		await fireEvent.click(
			sheet.getByRole("button", { name: "Change password" }),
		);

		await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
		expect(mockUpdatePassword).toHaveBeenCalledExactlyOnceWith({
			currentPassword: "old-password",
			newPassword: "new-password-123",
		});
		expect(mockUpdateProfile).not.toHaveBeenCalled();
		expect(screen.getByTestId("account-signed-out-others")).toBeInTheDocument();
		const reopened = await openSheet("Change password");
		expect(reopened.getByLabelText("Current password")).toHaveValue("");
	});

	it("keeps the email sheet open on a password refusal and clears secrets on cancel", async () => {
		mockUpdateProfile.mockRejectedValue(
			new ApiError("raw refusal", {
				status: 400,
				errorKey: "profileTab.currentPasswordWrong",
			}),
		);
		renderSettingsPage();
		const sheet = await openSheet("Change email");
		await fireEvent.input(sheet.getByRole("textbox"), {
			target: { value: "new@example.com" },
		});
		await fireEvent.input(sheet.getByLabelText("Current password"), {
			target: { value: "wrong" },
		});
		await fireEvent.click(sheet.getByRole("button", { name: "Save email" }));
		expect(await sheet.findByRole("alert")).toHaveTextContent(
			"Current password is incorrect.",
		);
		await fireEvent.click(sheet.getByRole("button", { name: "Cancel" }));

		const reopened = await openSheet("Change email");
		expect(reopened.getByRole("textbox")).toHaveValue("user@example.com");
		expect(reopened.queryByLabelText("Current password")).toBeNull();
	});
});
