// @vitest-environment jsdom
vi.mock("$app/state", () => ({
	page: {
		get url() {
			return new URL(window.location.href);
		},
	},
}));

// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubLayoutForSpotlight } from "$lib/actions/spotlight.test-helpers";
import type { SpotlightId } from "$lib/app-places";
import type { AnalyticsResponse } from "$lib/client/api/settings";
import type { ModelId } from "$lib/model-types";
import { MIN_PASSWORD_LENGTH } from "$lib/shared/password-policy";
import { setReadAloudAvailable } from "$lib/stores/read-aloud";
import { uiLanguage } from "$lib/stores/settings";
import {
	pendingSpotlight,
	requestSpotlight,
	spotlightRequest,
} from "$lib/stores/spotlight";
import SettingsProfileTab from "./SettingsProfileTab.svelte";

// The Read aloud card loads its own data once read aloud is on.
vi.mock("$lib/client/api/read-aloud-voices", async (importOriginal) => ({
	...(await importOriginal<
		typeof import("$lib/client/api/read-aloud-voices")
	>()),
	fetchReadAloudVoices: vi.fn(async () => ({
		builtIn: [
			{ key: "imogen", name: "Imogen", language: "en" },
			{ key: "berta", name: "Berta", language: "hu" },
		],
		voices: [],
		choice: { en: "imogen", hu: "berta" },
		defaultSpeed: 1,
	})),
}));

vi.mock("chart.js/auto", () => {
	class Chart {
		static getChart = vi.fn(() => null);
		destroy = vi.fn();
	}
	return { Chart };
});

vi.mock("$lib/client/api/skills", () => ({
	createUserSkill: vi.fn(),
	createUserSkillVariant: vi.fn(),
	deleteUserSkill: vi.fn(),
	deleteUserSkillVariant: vi.fn(),
	fetchSystemSkillSummaries: vi.fn(),
	fetchUserSkills: vi.fn(),
	fetchUserSkillVariants: vi.fn(),
	updateUserSkill: vi.fn(),
	updateUserSkillVariant: vi.fn(),
}));

import {
	fetchSystemSkillSummaries,
	fetchUserSkills,
	fetchUserSkillVariants,
} from "$lib/client/api/skills";

const mockFetchUserSkills = fetchUserSkills as ReturnType<typeof vi.fn>;
const mockFetchUserSkillVariants = fetchUserSkillVariants as ReturnType<
	typeof vi.fn
>;
const mockFetchSystemSkillSummaries = fetchSystemSkillSummaries as ReturnType<
	typeof vi.fn
>;

const baseProps = {
	userId: "user-1",
	userDisplayName: "User",
	userEmail: "user@example.com",
	onOpenPictureEditor: vi.fn(),
	onRemovePhoto: vi.fn(),
	name: "User",
	email: "user@example.com",
	currentPassword: "",
	newPassword: "",
	confirmPassword: "",
	showCurrentPw: false,
	showNewPw: false,
	showConfirmPw: false,
	onSaveAccount: vi.fn(),
	onDiscardAccount: vi.fn(),
	availableModels: [
		{ id: "model1" as ModelId, displayName: "Model 1" },
		{ id: "model2" as ModelId, displayName: "Model 2" },
	],
	selectedTheme: "system" as const,
	selectedTitleLanguage: "auto" as const,
	selectedUiLanguage: "en" as const,
	onChangeTheme: vi.fn(),
	onChangeTitleLanguage: vi.fn(),
	onChangeUiLanguage: vi.fn(),
	onOpenDownloadArchive: vi.fn(),
	onOpenClearMemory: vi.fn(),
	onOpenClearWorkspace: vi.fn(),
	onOpenDeleteModal: vi.fn(),
};

const renderTab = (overrides: Record<string, unknown> = {}) =>
	render(SettingsProfileTab, {
		...baseProps,
		selectedModel: null,
		effectiveModel: "model1",
		systemDefaultModel: "model1",
		onChangeModel: vi.fn(),
		skillsEnabled: true,
		...overrides,
	});

const cardTitle = { selector: "h2.settings-card-title" };

beforeEach(() => {
	vi.clearAllMocks();
	mockFetchUserSkills.mockResolvedValue([]);
	mockFetchUserSkillVariants.mockResolvedValue([]);
	mockFetchSystemSkillSummaries.mockResolvedValue([]);
});

describe("SettingsProfileTab — the six cards", () => {
	it("renders the cards in the reading order the phone shows", () => {
		renderTab({
			personalAnalyticsData: null,
		});

		const order = [
			"Your account",
			"Preferences",
			"Assistant behaviour",
			"Data & privacy",
			"Your Activity",
			"Things that cannot be undone",
		].map((title) => screen.getByText(title, cardTitle));

		for (const title of order) {
			expect(title).toBeInTheDocument();
		}

		for (let index = 1; index < order.length; index += 1) {
			expect(
				order[index - 1].compareDocumentPosition(order[index]) &
					Node.DOCUMENT_POSITION_FOLLOWING,
				`${order[index - 1].textContent} should precede ${order[index].textContent}`,
			).toBeTruthy();
		}
	});

	it("keeps EVERY feature the old five-section tab carried (no field dropped)", () => {
		renderTab({
			profilePicture: "https://example.com/p.png",
			personalityProfiles: [
				{ id: "p1", name: "Concise", description: "Short" },
			],
		});

		// Identity card: avatar controls, name, email, all three password boxes.
		expect(screen.getByLabelText("Upload photo")).toBeInTheDocument();
		expect(screen.getByLabelText("Remove photo")).toBeInTheDocument();
		expect(
			screen.getByRole("textbox", { name: "Display Name" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("textbox", { name: "Email Address" }),
		).toBeInTheDocument();
		expect(screen.getByLabelText("Current password")).toBeInTheDocument();
		expect(screen.getByLabelText("New password")).toBeInTheDocument();
		expect(screen.getByLabelText("Confirm new password")).toBeInTheDocument();

		// Preferences: model, style, appearance, both languages.
		expect(screen.getByText("Default model")).toBeInTheDocument();
		expect(screen.getByText("Conversation style")).toBeInTheDocument();
		expect(screen.getByText("Appearance")).toBeInTheDocument();
		expect(screen.getByText("Interface language")).toBeInTheDocument();
		expect(screen.getByText("Title language")).toBeInTheDocument();

		// Assistant: Memory switch, Skills, and the link to saved memories.
		expect(screen.getByRole("switch", { name: "Memory" })).toBeInTheDocument();
		expect(screen.getByTestId("skills-summary-card")).toBeInTheDocument();
		const memoryLink = screen.getByRole("link", {
			name: "Open Knowledge Base",
		});
		expect(memoryLink).toHaveAttribute("href", "/knowledge?tab=memory");
		expect(
			memoryLink.closest(".settings-row")?.querySelector(".settings-row-label"),
		).toHaveTextContent(/^Memory$/);

		// Data & privacy: policy, import (folded in from its own card), archive.
		expect(screen.getByText("Privacy policy")).toBeInTheDocument();
		expect(screen.getAllByText("Import from ChatGPT").length).toBeGreaterThan(
			0,
		);
		expect(screen.getByText("Download my data")).toBeInTheDocument();

		// Things that cannot be undone: all three, each with its consequence.
		expect(screen.getByText("Clear memory and knowledge")).toBeInTheDocument();
		expect(screen.getByText("Clear workspace data")).toBeInTheDocument();
		expect(screen.getByText("Delete account")).toBeInTheDocument();
	});

	it("drops the five desktop sub-tab pills and the group labels they scrolled to", () => {
		renderTab();

		// The old sticky anchor nav is gone.
		expect(
			screen.queryByRole("navigation", { name: "Profile sections" }),
		).not.toBeInTheDocument();
		// So are the five standalone group headings it pointed at.
		expect(
			screen.queryByText("Account", { selector: "p.settings-group-label" }),
		).not.toBeInTheDocument();
	});

	it("puts the three irreversible actions in their own bordered card, last", () => {
		renderTab();

		const danger = screen.getByTestId("profile-danger-card");
		expect(danger).toHaveClass("settings-card-danger");

		for (const action of [
			"Clear memory and knowledge",
			"Clear workspace data",
			"Delete account",
		]) {
			expect(
				within(danger).getByRole("button", { name: action }),
			).toBeInTheDocument();
		}

		// Download my data is NOT in it — it is not irreversible.
		expect(
			within(danger).queryByRole("button", { name: "Download my data" }),
		).not.toBeInTheDocument();
	});

	it("fires every destructive and export callback", async () => {
		const onOpenDownloadArchive = vi.fn();
		const onOpenClearMemory = vi.fn();
		const onOpenClearWorkspace = vi.fn();
		const onOpenDeleteModal = vi.fn();
		renderTab({
			onOpenDownloadArchive,
			onOpenClearMemory,
			onOpenClearWorkspace,
			onOpenDeleteModal,
		});

		await fireEvent.click(
			screen.getByRole("button", { name: "Download my data" }),
		);
		await fireEvent.click(
			screen.getByRole("button", { name: "Clear memory and knowledge" }),
		);
		await fireEvent.click(
			screen.getByRole("button", { name: "Clear workspace data" }),
		);
		await fireEvent.click(
			screen.getByRole("button", { name: "Delete account" }),
		);

		expect(onOpenDownloadArchive).toHaveBeenCalledOnce();
		expect(onOpenClearMemory).toHaveBeenCalledOnce();
		expect(onOpenClearWorkspace).toHaveBeenCalledOnce();
		expect(onOpenDeleteModal).toHaveBeenCalledOnce();
	});

	it("fires the avatar callbacks", async () => {
		const onOpenPictureEditor = vi.fn();
		const onRemovePhoto = vi.fn();
		renderTab({
			onOpenPictureEditor,
			onRemovePhoto,
			profilePicture: "https://example.com/p.png",
		});

		await fireEvent.click(screen.getByLabelText("Upload photo"));
		expect(onOpenPictureEditor).toHaveBeenCalledOnce();

		await fireEvent.click(screen.getByLabelText("Remove photo"));
		expect(onRemovePhoto).toHaveBeenCalledOnce();
	});

	it("still links the privacy policy straight to the public /privacy route (ADR 0044 Decision 5)", () => {
		renderTab();

		const link = screen.getByLabelText("Privacy policy");
		expect(link.tagName).toBe("A");
		expect(link).toHaveAttribute("href", "/privacy");
	});

	it("surfaces a privacy action's outcome", () => {
		renderTab({
			privacyControlsError: "Wrong password",
			privacyControlsMessage: "Archive downloaded.",
		});

		expect(screen.getByText("Wrong password")).toBeInTheDocument();
		expect(screen.getByText("Archive downloaded.")).toBeInTheDocument();
	});
});

describe("SettingsProfileTab — one identity card, one Save", () => {
	it("carries a single Save with a Discard beside it", () => {
		renderTab();

		expect(screen.getByTestId("account-save")).toBeInTheDocument();
		expect(screen.getByTestId("account-discard")).toBeInTheDocument();
		// The two old Save buttons are gone.
		expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
		expect(
			screen.queryByRole("button", { name: "Change Password" }),
		).toBeNull();
	});

	it("says out loud that the password boxes are optional", () => {
		renderTab();

		expect(
			screen.getByText(/Leave the password boxes empty/),
		).toBeInTheDocument();
		expect(screen.getByText("Change password — optional")).toBeInTheDocument();
	});

	// The note used to say that emptying the password boxes is how a name AND an
	// email are saved on their own. Changing the email asks for the current
	// password, so that was wrong whenever the email changed.
	it("tells the truth about the email: it asks for the current password, whatever the boxes hold", async () => {
		const { uiLanguage } = await import("$lib/stores/settings");
		const { unmount } = renderTab();
		const english = screen.getByText(/Leave the password boxes empty/);
		expect(english).toHaveTextContent(
			"Leave the password boxes empty to keep your password. Changing your email asks for your current password.",
		);
		expect(english).not.toHaveTextContent(/only your name and email/i);
		unmount();

		uiLanguage.set("hu");
		try {
			renderTab();
			const hungarian = screen.getByText(/Ha üresen hagyod a jelszómezőket/);
			expect(hungarian).toHaveTextContent(
				"Ha üresen hagyod a jelszómezőket, a jelszó nem változik. Az e-mail-cím módosításához a jelenlegi jelszavad kell.",
			);
			expect(hungarian).not.toHaveTextContent(/csak a nevedet/);
		} finally {
			uiLanguage.set("en");
		}
	});

	it("names the minimum length in the placeholders of the new and the confirm box", () => {
		renderTab();

		// Two boxes share the line, and the number comes from the one constant.
		expect(
			screen.getAllByPlaceholderText(
				`At least ${MIN_PASSWORD_LENGTH} characters`,
			),
		).toHaveLength(2);
	});

	it("calls the one Save and the one Discard", async () => {
		const onSaveAccount = vi.fn();
		const onDiscardAccount = vi.fn();
		renderTab({ onSaveAccount, onDiscardAccount, accountDirty: true });

		await fireEvent.click(screen.getByTestId("account-save"));
		expect(onSaveAccount).toHaveBeenCalledOnce();

		await fireEvent.click(screen.getByTestId("account-discard"));
		expect(onDiscardAccount).toHaveBeenCalledOnce();
	});

	it("leaves Discard inert until something is actually dirty", () => {
		renderTab({ accountDirty: false });
		expect(screen.getByTestId("account-discard")).toBeDisabled();
	});

	it("shows when the card last went clean, and nothing when it never has", () => {
		const { unmount } = renderTab({ savedAtLabel: "12:02" });
		expect(screen.getByTestId("account-saved-at")).toHaveTextContent(
			"Saved 12:02",
		);
		unmount();

		renderTab();
		expect(screen.queryByTestId("account-saved-at")).toBeNull();
	});

	it("disables Save while it is in flight and says so", () => {
		renderTab({ accountSaving: true });

		const save = screen.getByTestId("account-save");
		expect(save).toBeDisabled();
		expect(save).toHaveTextContent("Saving...");
	});

	it("names the other devices a password change signed out, and says nothing when there were none", () => {
		const { unmount } = renderTab({ signedOutOtherDevices: 2 });
		expect(screen.getByTestId("account-signed-out-others")).toHaveTextContent(
			"You were signed out on your other devices.",
		);
		// A status line a screen reader announces when it appears.
		expect(screen.getByTestId("account-signed-out-others")).toHaveAttribute(
			"role",
			"status",
		);
		unmount();

		renderTab({ signedOutOtherDevices: 0 });
		expect(screen.queryByTestId("account-signed-out-others")).toBeNull();
	});

	it("asks for the account password under the email only while the email is a new one", () => {
		const { unmount } = renderTab();
		expect(screen.queryByTestId("email-change-password")).toBeNull();
		unmount();

		renderTab({ email: "new@example.com" });
		const box = screen.getByTestId("email-change-password");
		const field = within(box).getByLabelText("Current password");
		expect(field).toHaveAttribute("type", "password");
		expect(field).toHaveAttribute("autocomplete", "current-password");
		// The email box comes first on the card, so its password box follows it
		// and precedes the password change's own boxes.
		const emailInput = screen.getByRole("textbox", { name: "Email Address" });
		expect(
			emailInput.compareDocumentPosition(box) &
				Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
		expect(
			box.compareDocumentPosition(
				screen.getByText("Change password — optional"),
			) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();
	});

	it("keeps the email's password box away for the same address in other letters", () => {
		renderTab({ email: "USER@Example.com" });

		expect(screen.queryByTestId("email-change-password")).toBeNull();
	});

	it("shows the email's password box when the server asked for the password, though the address looks unchanged", () => {
		renderTab({ emailPasswordWanted: true });

		expect(
			within(screen.getByTestId("email-change-password")).getByLabelText(
				"Current password",
			),
		).toBeInTheDocument();
	});

	it("reads the new email's password box in Hungarian in a Hungarian interface", async () => {
		const { uiLanguage } = await import("$lib/stores/settings");
		uiLanguage.set("hu");
		try {
			renderTab({ email: "uj@example.com" });
			expect(
				within(screen.getByTestId("email-change-password")).getByLabelText(
					"Jelenlegi jelszó",
				),
			).toBeInTheDocument();
		} finally {
			uiLanguage.set("en");
		}
	});

	it("says it in Hungarian in a Hungarian interface", async () => {
		const { uiLanguage } = await import("$lib/stores/settings");
		uiLanguage.set("hu");
		try {
			renderTab({ signedOutOtherDevices: 1 });
			expect(screen.getByTestId("account-signed-out-others")).toHaveTextContent(
				"A többi eszközödön kijelentkeztettünk.",
			);
		} finally {
			uiLanguage.set("en");
		}
	});
});

describe("SettingsProfileTab — the default model select", () => {
	it("shows what System default resolves to and emits null for inheritance", async () => {
		const onChangeModel = vi.fn();
		renderTab({
			selectedModel: null,
			effectiveModel: "model2",
			systemDefaultModel: "model2",
			onChangeModel,
		});

		const select = screen.getByTestId(
			"settings-default-model-select",
		) as HTMLSelectElement;
		expect(select.value).toBe("");
		expect(select.options[0].textContent?.trim()).toBe(
			"System default: Model 2",
		);
		// The system default is not repeated as an explicit option.
		expect([...select.options].map((option) => option.value)).toEqual([
			"",
			"model1",
		]);

		await fireEvent.change(select, { target: { value: "model1" } });
		expect(onChangeModel).toHaveBeenCalledWith("model1");

		await fireEvent.change(select, { target: { value: "" } });
		expect(onChangeModel).toHaveBeenLastCalledWith(null);
	});

	it("keeps the admin system default distinct from an explicit user override", () => {
		renderTab({
			selectedModel: "model2",
			effectiveModel: "model2",
			systemDefaultModel: "model1",
		});

		const select = screen.getByTestId(
			"settings-default-model-select",
		) as HTMLSelectElement;
		expect(select.value).toBe("model2");
		expect(select.options[0].textContent?.trim()).toBe(
			"System default: Model 1",
		);
	});

	it("replaces the 44px-per-model pill grid with one select, however many models there are", () => {
		const availableModels: Array<{ id: ModelId; displayName: string }> = [
			{ id: "model1" as ModelId, displayName: "Model 1" },
			...Array.from({ length: 12 }, (_, index) => ({
				id: `provider:test-provider:model-${index}` as ModelId,
				displayName: `Provider Model With A Long Display Name ${index + 1}`,
			})),
		];

		const { container } = renderTab({ availableModels });

		expect(
			container.querySelector('[data-testid="settings-default-model-grid"]'),
		).toBeNull();
		const select = screen.getByTestId(
			"settings-default-model-select",
		) as HTMLSelectElement;
		expect(select.options).toHaveLength(availableModels.length);
		expect(screen.getByText("12 other models available")).toBeInTheDocument();
	});
});

describe("SettingsProfileTab — preference rows", () => {
	it("drives appearance, interface language and title language from segmented controls", async () => {
		const onChangeTheme = vi.fn();
		const onChangeUiLanguage = vi.fn();
		const onChangeTitleLanguage = vi.fn();
		renderTab({ onChangeTheme, onChangeUiLanguage, onChangeTitleLanguage });

		const appearance = screen.getByRole("group", { name: "Appearance" });
		const system = within(appearance).getByRole("button", { name: "System" });
		expect(system).toHaveAttribute("aria-pressed", "true");
		await fireEvent.click(
			within(appearance).getByRole("button", { name: "Dark" }),
		);
		expect(onChangeTheme).toHaveBeenCalledWith("dark");

		const uiLang = screen.getByRole("group", { name: "Interface language" });
		await fireEvent.click(
			within(uiLang).getByRole("button", { name: "Magyar" }),
		);
		expect(onChangeUiLanguage).toHaveBeenCalledWith("hu");

		const titleLang = screen.getByRole("group", { name: "Title language" });
		await fireEvent.click(
			within(titleLang).getByRole("button", { name: "English" }),
		);
		expect(onChangeTitleLanguage).toHaveBeenCalledWith("en");
	});

	it("offers conversation style as a select, and only when profiles exist", async () => {
		const onChangePersonality = vi.fn();
		const { unmount } = renderTab();
		expect(
			screen.queryByTestId("settings-conversation-style-select"),
		).toBeNull();
		unmount();

		renderTab({
			personalityProfiles: [{ id: "p1", name: "Concise", description: "" }],
			onChangePersonality,
		});
		const select = screen.getByTestId("settings-conversation-style-select");
		await fireEvent.change(select, { target: { value: "p1" } });
		expect(onChangePersonality).toHaveBeenCalledWith("p1");

		await fireEvent.change(select, { target: { value: "" } });
		expect(onChangePersonality).toHaveBeenLastCalledWith(null);
	});

	// "Send with Enter": the person's own switch for the message box's keys. Off
	// by default; on, Enter sends and Shift+Enter writes a new line.
	it("reflects the Send with Enter switch, names it in words and toggles it", async () => {
		const onChangeSendWithEnter = vi.fn();
		const { unmount } = renderTab({
			sendWithEnter: false,
			onChangeSendWithEnter,
		});

		const toggle = screen.getByRole("switch", { name: "Send with Enter" });
		expect(toggle).toHaveAttribute("aria-checked", "false");
		const row = toggle.closest(".settings-row") as HTMLElement;
		expect(within(row).getByText("Off")).toBeInTheDocument();
		expect(
			within(row).getByText(/Shift\+Enter starts a new line/),
		).toBeInTheDocument();
		expect(within(row).getByText(/On a touch screen/)).toBeInTheDocument();

		await fireEvent.click(toggle);
		expect(onChangeSendWithEnter).toHaveBeenCalledWith(true);
		unmount();

		renderTab({ sendWithEnter: true });
		const on = screen.getByRole("switch", { name: "Send with Enter" });
		expect(on).toHaveAttribute("aria-checked", "true");
		expect(
			within(on.closest(".settings-row") as HTMLElement).getByText("On"),
		).toBeInTheDocument();
	});

	it("draws the Send with Enter switch off when the page says nothing, and holds it still while it saves", () => {
		const { unmount } = renderTab();
		expect(
			screen.getByRole("switch", { name: "Send with Enter" }),
		).toHaveAttribute("aria-checked", "false");
		unmount();

		renderTab({ sendWithEnterSaving: true });
		expect(
			screen.getByRole("switch", { name: "Send with Enter" }),
		).toBeDisabled();
	});

	it("puts the Send with Enter switch last in the Preferences card", () => {
		const { container } = renderTab();

		const rows = [
			...container.querySelectorAll(
				"#settings-section-preferences .settings-row",
			),
		];
		expect(
			within(rows.at(-1) as HTMLElement).getByRole("switch", {
				name: "Send with Enter",
			}),
		).toBeInTheDocument();
	});

	it("names the switch in Hungarian too", () => {
		uiLanguage.set("hu");
		try {
			renderTab();
			const toggle = screen.getByRole("switch", { name: "Küldés Enterrel" });
			expect(
				within(toggle.closest(".settings-row") as HTMLElement).getByText(
					/Shift\+Enter új sort kezd/,
				),
			).toBeInTheDocument();
		} finally {
			uiLanguage.set("en");
		}
	});
});

describe("SettingsProfileTab — assistant behaviour", () => {
	it("reflects the memory state, names it in words and toggles it", async () => {
		const onChangeMemoryEnabled = vi.fn();
		const { unmount } = renderTab({
			memoryEnabled: true,
			onChangeMemoryEnabled,
		});

		const toggle = screen.getByRole("switch", { name: "Memory" });
		expect(toggle).toHaveAttribute("aria-checked", "true");
		const memoryRow = toggle.closest(".settings-row") as HTMLElement;
		expect(within(memoryRow).getByText("On")).toBeInTheDocument();

		await fireEvent.click(toggle);
		expect(onChangeMemoryEnabled).toHaveBeenCalledWith(false);
		unmount();

		renderTab({ memoryEnabled: false });
		const off = screen.getByRole("switch", { name: "Memory" });
		expect(off).toHaveAttribute("aria-checked", "false");
		expect(
			within(off.closest(".settings-row") as HTMLElement).getByText("Off"),
		).toBeInTheDocument();
		expect(screen.getByText(/pause all learning/i)).toBeInTheDocument();
	});

	// "Pictures and videos": the person's own switch for whether Alfy may make
	// pictures and videos in their chats. On by default; off, it makes none and
	// what was made stays.
	it("reflects the Pictures and videos switch, names it in words and toggles it", async () => {
		const onChangePicturesAndVideos = vi.fn();
		const { unmount } = renderTab({
			picturesAndVideosEnabled: true,
			onChangePicturesAndVideos,
		});

		const toggle = screen.getByRole("switch", { name: "Pictures and videos" });
		expect(toggle).toHaveAttribute("aria-checked", "true");
		const row = toggle.closest(".settings-row") as HTMLElement;
		expect(within(row).getByText("On")).toBeInTheDocument();
		expect(within(row).getByText(/when you ask/i)).toBeInTheDocument();

		await fireEvent.click(toggle);
		expect(onChangePicturesAndVideos).toHaveBeenCalledWith(false);
		unmount();

		renderTab({ picturesAndVideosEnabled: false });
		const off = screen.getByRole("switch", { name: "Pictures and videos" });
		expect(off).toHaveAttribute("aria-checked", "false");
		expect(
			within(off.closest(".settings-row") as HTMLElement).getByText("Off"),
		).toBeInTheDocument();
	});

	it("draws the Pictures and videos switch on when the page says nothing, and holds it still while it saves", () => {
		const { unmount } = renderTab();
		expect(
			screen.getByRole("switch", { name: "Pictures and videos" }),
		).toHaveAttribute("aria-checked", "true");
		unmount();

		renderTab({ picturesAndVideosSaving: true });
		expect(
			screen.getByRole("switch", { name: "Pictures and videos" }),
		).toBeDisabled();
	});

	it("puts the Pictures and videos switch in the Assistant card, right after Memory", () => {
		const { container } = renderTab();

		const rows = [
			...container.querySelectorAll(
				"#settings-section-assistant .settings-row",
			),
		];
		const memoryAt = rows.findIndex((row) => row.id === "settings-memory-card");
		expect(memoryAt).toBeGreaterThanOrEqual(0);
		expect(
			within(rows[memoryAt + 1] as HTMLElement).getByRole("switch", {
				name: "Pictures and videos",
			}),
		).toBeInTheDocument();
	});

	// /settings?section=memory (linked from the Knowledge memory empty state)
	// looks this id up, scrolls it into view and rings it for two seconds. The
	// rebuild moved the id onto the wrapper that holds ALL the assistant rows,
	// so the ring was drawn around the Skills and Memory-profile rows too — and
	// as a square, because the wrapper has no radius of its own.
	it("puts the memory deep-link target on the memory row itself", () => {
		const { container } = renderTab();

		const target = container.querySelector("#settings-memory-card");
		expect(target).not.toBeNull();
		expect(target?.classList.contains("settings-row")).toBe(true);
		expect(target?.classList.contains("settings-rows")).toBe(false);
		// It is the row the link is about, and no other row rides along.
		expect(target?.textContent).toContain("Memory");
		expect(target?.querySelector('[role="switch"]')).not.toBeNull();
		expect(target?.textContent).not.toContain("Manage skills");
	});

	it("links the memory profile to the Knowledge Base", () => {
		renderTab();

		const link = screen.getByLabelText("Open Knowledge Base");
		expect(link.tagName).toBe("A");
		expect(link).toHaveAttribute("href", "/knowledge?tab=memory");
	});

	it("opens the re-homed Skills manager and comes back", async () => {
		renderTab();

		expect(screen.queryByText("Private skills")).not.toBeInTheDocument();
		await fireEvent.click(screen.getByTestId("skills-summary-card"));

		await waitFor(() =>
			expect(screen.getByText("Private skills")).toBeInTheDocument(),
		);
		expect(
			screen.getByRole("button", { name: "New skill" }),
		).toBeInTheDocument();

		await fireEvent.click(screen.getByRole("button", { name: /Back/ }));
		expect(screen.queryByText("Private skills")).not.toBeInTheDocument();
		expect(screen.getByTestId("skills-summary-card")).toBeInTheDocument();
	});

	it("derives the enabled/disabled counts from the skills data", async () => {
		const skill = (id: string, enabled: boolean) => ({
			id,
			ownership: "user",
			displayName: id,
			description: "",
			instructions: "",
			activationExamples: [],
			enabled,
			durationPolicy: "next_message",
			questionPolicy: "none",
			notesPolicy: "none",
			sourceScope: "current_conversation",
			creationSource: "user_created",
			version: 1,
			createdAt: 1,
			updatedAt: 1,
		});
		mockFetchUserSkills.mockResolvedValue([
			skill("skill-1", true),
			skill("skill-2", false),
		]);

		renderTab();

		await waitFor(() =>
			expect(screen.getByText("1 enabled")).toBeInTheDocument(),
		);
		expect(screen.getByText("1 disabled")).toBeInTheDocument();
	});

	it("opens the Skills manager when the address asks for it", async () => {
		// The composer's Manage skills and a saved draft's Open in Skills land
		// here: /settings?section=skills.
		mockFetchUserSkills.mockResolvedValue([]);
		window.history.replaceState({}, "", "/settings?section=skills");
		try {
			renderTab();

			expect(await screen.findByTestId("skills-manager")).toBeInTheDocument();
		} finally {
			window.history.replaceState({}, "", "/");
		}
	});

	it("says skills are off and offers no manager when the workspace disabled them", () => {
		renderTab({ skillsEnabled: false });

		expect(
			screen.getByText("Skills are disabled by your workspace administrator."),
		).toBeInTheDocument();
		expect(screen.queryByTestId("skills-summary-card")).toBeNull();
	});
});

describe("SettingsProfileTab — Your Activity summary and full view", () => {
	const personalAnalyticsData: AnalyticsResponse = {
		availableMonths: ["2026-06"],
		personal: {
			byModel: [],
			byProvider: [],
			totalMessages: 4812,
			modelCalls: 9001,
			avgGenerationMs: 1200,
			totalTokens: 18_400_000,
			promptTokens: 1000,
			cachedInputTokens: 0,
			outputTokens: 12_800_000,
			reasoningTokens: 5_600_000,
			totalCostUsd: 3.14,
			favoriteModel: "model1",
			chatCount: 312,
		},
	};

	it("summarises the usage instead of printing the whole analytics surface", () => {
		renderTab({
			personalAnalyticsData,
			modelNames: { model1: "Flash-Next" },
		});

		expect(screen.getByText("18.4M")).toBeInTheDocument();
		expect(screen.getByText("Tokens, all time")).toBeInTheDocument();
		expect(
			screen.getByText("12.8M completion · 5.6M reasoning"),
		).toBeInTheDocument();
		expect(screen.getByText("4,812")).toBeInTheDocument();
		expect(screen.getByText("312")).toBeInTheDocument();
		expect(screen.getByText("Flash-Next")).toBeInTheDocument();

		// The full analytics surface is NOT inline any more.
		expect(screen.queryByText("Messages sent")).not.toBeInTheDocument();
	});

	it("opens the full view from the summary and comes back", async () => {
		renderTab({ personalAnalyticsData });

		await fireEvent.click(screen.getByTestId("activity-open"));
		expect(screen.getByTestId("activity-fullview")).toBeInTheDocument();
		expect(screen.getByText("Messages sent")).toBeInTheDocument();
		expect(screen.getByText("Tokens used")).toBeInTheDocument();
		expect(screen.getByText("Conversations")).toBeInTheDocument();

		await fireEvent.click(
			screen.getByRole("button", { name: "Back to Profile" }),
		);
		expect(screen.queryByTestId("activity-fullview")).toBeNull();
		expect(screen.getByText("18.4M")).toBeInTheDocument();
	});

	it("does NOT render system-level analytics anywhere in the tab", async () => {
		renderTab({ personalAnalyticsData });

		await fireEvent.click(screen.getByTestId("activity-open"));

		expect(screen.queryByText("System Overview")).not.toBeInTheDocument();
		expect(screen.queryByText("Per-User Breakdown")).not.toBeInTheDocument();
		expect(screen.queryByText("Excluded Users")).not.toBeInTheDocument();
	});

	it("says so plainly when there is nothing to summarise", () => {
		renderTab({ personalAnalyticsData: null });
		expect(screen.getByText("Nothing recorded yet.")).toBeInTheDocument();
	});

	it("tells a failed load apart from an empty account, and offers the retry", async () => {
		const onRetryPersonalAnalytics = vi.fn();
		renderTab({
			personalAnalyticsData: null,
			personalAnalyticsError: "Failed to load analytics",
			onRetryPersonalAnalytics,
		});

		expect(screen.getByTestId("activity-error")).toHaveTextContent(
			"Failed to load analytics",
		);
		expect(screen.queryByText("Nothing recorded yet.")).toBeNull();

		await fireEvent.click(screen.getByTestId("activity-retry"));
		expect(onRetryPersonalAnalytics).toHaveBeenCalled();
	});

	it("shows loading, not an error, while the first load is still in flight", () => {
		renderTab({
			personalAnalyticsData: null,
			personalAnalyticsLoading: true,
		});
		expect(screen.queryByTestId("activity-error")).toBeNull();
		expect(screen.queryByText("Nothing recorded yet.")).toBeNull();
	});
});

describe("SettingsProfileTab — the phone jump-list", () => {
	function stubMatchMedia(matches: boolean) {
		vi.stubGlobal(
			"matchMedia",
			vi.fn((query: string) => ({
				matches,
				media: query,
				onchange: null,
				addListener: () => undefined,
				removeListener: () => undefined,
				addEventListener: () => undefined,
				removeEventListener: () => undefined,
				dispatchEvent: () => false,
			})),
		);
	}

	function spyOnScrollIntoView() {
		const original = HTMLElement.prototype.scrollIntoView;
		if (!original) {
			Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
				configurable: true,
				value: vi.fn(),
			});
		}
		const spy = vi
			.spyOn(HTMLElement.prototype, "scrollIntoView")
			.mockImplementation(() => undefined);
		return {
			spy,
			restore() {
				spy.mockRestore();
				if (!original) {
					Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
				}
			},
		};
	}

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	const expected = [
		{ label: "Account", id: "settings-section-account" },
		{ label: "Preferences", id: "settings-section-preferences" },
		{ label: "Assistant", id: "settings-section-assistant" },
		{ label: "Data & privacy", id: "settings-section-data-privacy" },
	];

	it("is four chips — one per card, never a filter over hidden content", () => {
		renderTab();

		const nav = screen.getByRole("navigation", { name: "Jump to a section" });
		const chips = within(nav).getAllByRole("link");
		expect(chips).toHaveLength(expected.length);

		expected.forEach(({ label, id }, index) => {
			expect(chips[index]).toHaveTextContent(label);
			expect(chips[index]).toHaveAttribute("href", `#${id}`);
			expect(document.getElementById(id)).not.toBeNull();
		});
	});

	it("smooth-scrolls to the card, and jumps instantly under reduced motion", async () => {
		const first = spyOnScrollIntoView();
		renderTab();
		const nav = screen.getByRole("navigation", { name: "Jump to a section" });
		await fireEvent.click(within(nav).getByRole("link", { name: "Assistant" }));
		expect(first.spy).toHaveBeenCalledWith(
			expect.objectContaining({ behavior: "smooth" }),
		);
		first.restore();

		stubMatchMedia(true);
		const second = spyOnScrollIntoView();
		renderTab();
		const navs = screen.getAllByRole("navigation", {
			name: "Jump to a section",
		});
		await fireEvent.click(
			within(navs[navs.length - 1]).getByRole("link", { name: "Assistant" }),
		);
		expect(second.spy).toHaveBeenCalledWith(
			expect.objectContaining({ behavior: "auto" }),
		);
		second.restore();
	});
});

describe("SettingsProfileTab — the Account card's two-step row", () => {
	it("shows it off with a Turn on action", () => {
		renderTab({
			twoStep: { enabled: false, since: null, backupCodesLeft: 0 },
		});

		expect(screen.getByText("Two-step sign-in")).toBeInTheDocument();
		expect(
			screen.getByText("Off. Ask for a code from your phone when you sign in."),
		).toBeInTheDocument();
		expect(screen.getByRole("button", { name: "Turn on" })).toBeInTheDocument();
	});

	it("shows it on with the date, the codes left and both actions", () => {
		renderTab({
			twoStep: {
				enabled: true,
				since: Date.UTC(2026, 9, 15),
				backupCodesLeft: 8,
			},
		});

		expect(screen.getByTestId("two-step-on-badge")).toHaveTextContent("On");
		expect(
			screen.getByText(/Since .*2026.*8 of 10 backup codes left\./),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "New backup codes" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("button", { name: "Turn off" }),
		).toBeInTheDocument();
	});
});

// The Feature Guide's Show me rings the Profile tab's controls. It asks and
// then goes to Settings, so the request is waiting when the tab mounts and
// each control's marker takes it as it is drawn.
describe("SettingsProfileTab — the guide's Show me", () => {
	let restoreLayout: () => void = () => undefined;

	const aStyle = { id: "p1", name: "Concise", description: "Short" };

	/** The element each spotlight rings on the Profile tab. */
	const targets: Array<[SpotlightId, () => Element | null]> = [
		[
			"settings.instructions",
			() =>
				screen
					.getByTestId("personal-instructions-open")
					.closest(".settings-row"),
		],
		["settings.style", () => screen.getByTestId("settings-style-group")],
		[
			"settings.language",
			() => screen.getByRole("group", { name: "Interface language" }),
		],
		[
			"settings.skills",
			() => screen.getByTestId("skills-summary-card").closest(".settings-row"),
		],
		[
			"settings.pictures",
			() =>
				screen
					.getByRole("switch", { name: "Pictures and videos" })
					.closest(".settings-row"),
		],
		[
			"settings.sendWithEnter",
			() =>
				screen
					.getByRole("switch", { name: "Send with Enter" })
					.closest(".settings-row"),
		],
		[
			"settings.data",
			() => document.getElementById("settings-section-data-privacy"),
		],
		[
			"settings.activity",
			() => document.getElementById("settings-section-your-activity"),
		],
		["settings.twoStep", () => screen.getByTestId("two-step-row")],
	];

	const ringing = () => [...document.querySelectorAll(".spotlight-ring")];

	beforeEach(() => {
		// The ring waits one animation frame; the test steps it by hand.
		vi.useFakeTimers({
			toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
		});
		restoreLayout = stubLayoutForSpotlight();
		spotlightRequest.set(null);
	});

	afterEach(() => {
		restoreLayout();
		vi.useRealTimers();
		spotlightRequest.set(null);
	});

	it.each(targets)("rings %s on request", (spotlight, target) => {
		requestSpotlight(spotlight);

		renderTab({ personalityProfiles: [aStyle] });

		expect(get(spotlightRequest)).toBeNull();
		vi.advanceTimersToNextFrame();
		const element = target();
		expect(element).not.toBeNull();
		// That one and no other, and it was the one scrolled to.
		expect(ringing()).toEqual([element]);
		expect(
			vi.mocked((element as HTMLElement).scrollIntoView).mock.contexts,
		).toEqual([element]);
	});

	it.each(targets)(
		"rings %s when the request comes after the tab is drawn",
		(spotlight, target) => {
			renderTab({ personalityProfiles: [aStyle] });

			requestSpotlight(spotlight);

			expect(get(spotlightRequest)).toBeNull();
			vi.advanceTimersToNextFrame();
			expect(ringing()).toEqual([target()]);
		},
	);

	it("rings the two rows of Style and model together", () => {
		requestSpotlight("settings.style");
		renderTab({ personalityProfiles: [aStyle] });
		vi.advanceTimersToNextFrame();

		const group = screen.getByTestId("settings-style-group");
		expect(group).toHaveClass("spotlight-ring");
		expect(
			within(group).getByTestId("settings-default-model-select"),
		).toBeInTheDocument();
		expect(
			within(group).getByTestId("settings-conversation-style-select"),
		).toBeInTheDocument();
		// Appearance is the next row, and it is not part of the group.
		expect(within(group).queryByText("Appearance")).toBeNull();
	});

	it("rings the model row alone when no style is offered", () => {
		requestSpotlight("settings.style");
		renderTab({ personalityProfiles: [] });
		vi.advanceTimersToNextFrame();

		const group = screen.getByTestId("settings-style-group");
		expect(ringing()).toEqual([group]);
		expect(
			within(group).getByTestId("settings-default-model-select"),
		).toBeInTheDocument();
		expect(
			screen.queryByTestId("settings-conversation-style-select"),
		).toBeNull();
	});

	it("rings the Skills row when skills are switched off, as the row is still there", () => {
		requestSpotlight("settings.skills");
		renderTab({ skillsEnabled: false });
		vi.advanceTimersToNextFrame();

		const row = screen
			.getByText("Skills are disabled by your workspace administrator.")
			.closest(".settings-row");
		expect(row).not.toBeNull();
		expect(ringing()).toEqual([row]);
	});

	it("rings the Interface language group and not the Title language group", () => {
		requestSpotlight("settings.language");
		renderTab();
		vi.advanceTimersToNextFrame();

		expect(ringing()).toEqual([
			screen.getByRole("group", { name: "Interface language" }),
		]);
		expect(
			screen.getByRole("group", { name: "Title language" }),
		).not.toHaveClass("spotlight-ring");
	});

	it("rings the Personal instructions row and not the Memory row", () => {
		requestSpotlight("settings.instructions");
		renderTab();
		vi.advanceTimersToNextFrame();

		const row = ringing()[0];
		expect(ringing()).toHaveLength(1);
		expect(row).toHaveClass("settings-row");
		expect(row.textContent).toContain("Personal instructions");
		expect(row.querySelector('[role="switch"]')).toBeNull();
		// The memory deep link's own target is a different row.
		expect(row.id).toBe("");
	});

	it("leaves a request for a control of another tab waiting", () => {
		requestSpotlight("settings.connections");
		renderTab();
		vi.advanceTimersToNextFrame();

		expect(ringing()).toEqual([]);
		expect(pendingSpotlight(get(spotlightRequest))).toBe(
			"settings.connections",
		);
	});

	it("takes no request while a full view replaces the cards", async () => {
		// The Skills manager and the Activity view take the Profile's place.
		// Their cards are not drawn, and the request is left for the lapse.
		renderTab();
		await fireEvent.click(screen.getByTestId("skills-summary-card"));
		await screen.findByTestId("skills-manager");

		requestSpotlight("settings.data");
		vi.advanceTimersToNextFrame();

		expect(ringing()).toEqual([]);
		expect(pendingSpotlight(get(spotlightRequest))).toBe("settings.data");
	});

	// The group is a wrapper where there was none, in a list whose rows draw
	// their separator as `.settings-row + .settings-row`. A wrapper breaks that
	// selector between itself and the next row, so the sheet says it again, and
	// gives the group the rows' own bleed and radius (the memory deep link's ring
	// was once drawn as a square around a wrapper, `settings-memory-card`).
	it("gives the group the look of the rows it holds", () => {
		const source = readFileSync(
			join(
				dirname(fileURLToPath(import.meta.url)),
				"SettingsProfileTab.svelte",
			),
			"utf-8",
		);
		const rule = (selector: RegExp) =>
			source.match(new RegExp(`${selector.source}\\s*\\{([^}]*)\\}`))?.[1];

		expect(rule(/\.settings-row-group \+ \.settings-row/)).toMatch(
			/border-top:\s*1px solid var\(--border-default\)/,
		);
		const group = rule(/\.settings-row-group/);
		expect(group).toMatch(/margin:\s*0 -0\.5rem/);
		expect(group).toMatch(/padding:\s*0 0\.5rem/);
		expect(group).toMatch(/border-radius:\s*var\(--radius-md\)/);
	});
});

// The zone the model is told as the person's clock. The browser saves its own
// without a prompt; this row shows the one that is saved and lets the person
// pick another from a few. A dumb prop component: the page owns the save.
describe("SettingsProfileTab — the time zone row", () => {
	const timeZoneSelect = () => screen.getByTestId("settings-time-zone-select");
	const optionValues = (select: HTMLElement) =>
		within(select)
			.getAllByRole("option")
			.map((option) => (option as HTMLOptionElement).value);

	it("is a Time zone select in the Preferences card, showing the stored zone", () => {
		renderTab({ selectedTimeZone: "Europe/Budapest" });

		const preferences = document.getElementById("settings-section-preferences");
		expect(preferences).not.toBeNull();
		expect(
			within(preferences as HTMLElement).getByTestId(
				"settings-time-zone-select",
			),
		).toBe(timeZoneSelect());
		expect(
			screen.getByRole("combobox", { name: "Time zone" }),
		).toBeInTheDocument();
		expect(timeZoneSelect()).toHaveValue("Europe/Budapest");
		expect(
			screen.getByText("Lets AlfyAI know your local date and time."),
		).toBeInTheDocument();
	});

	it("offers a few zones in a stable order, with the offset in force, and the stored zone when it is not among them", () => {
		renderTab({ selectedTimeZone: "Asia/Kolkata" });

		const values = optionValues(timeZoneSelect());
		expect(values).toContain("Europe/Budapest");
		expect(values).toContain("UTC");
		expect(values.filter((zone) => zone === "Asia/Kolkata")).toHaveLength(1);
		expect(values.length).toBeLessThan(25);
		expect(values).toEqual([...values].sort());
		// Kolkata keeps one offset all year, so its label is the same on any day.
		expect(
			within(timeZoneSelect()).getByRole("option", {
				name: "Asia/Kolkata (UTC+05:30)",
			}),
		).toBeInTheDocument();
		expect(timeZoneSelect()).toHaveValue("Asia/Kolkata");
	});

	// The device's zone sits alone under its own heading, so the marker costs the
	// closed select no width: a label that said "this device" after the offset was
	// cut off by the control ("Europe/Budapest (UTC+01:00) · this d").
	it("lists the zone this device reports under its own heading, and selects it when none is stored yet", () => {
		renderTab({ selectedTimeZone: null, detectedTimeZone: "Asia/Kolkata" });

		const device = within(timeZoneSelect()).getByRole("group", {
			name: "This device",
		});
		expect(
			within(device)
				.getAllByRole("option")
				.map((option) => option.textContent),
		).toEqual(["Asia/Kolkata (UTC+05:30)"]);
		expect(timeZoneSelect()).toHaveValue("Asia/Kolkata");
	});

	it("keeps the device's zone under its heading when another is stored, and the rest under another", () => {
		renderTab({
			selectedTimeZone: "Asia/Tokyo",
			detectedTimeZone: "Asia/Kolkata",
		});

		const device = within(timeZoneSelect()).getByRole("group", {
			name: "This device",
		});
		const others = within(timeZoneSelect()).getByRole("group", {
			name: "Other zones",
		});
		expect(within(device).getAllByRole("option")).toHaveLength(1);
		expect(
			within(device).getByRole("option", { name: "Asia/Kolkata (UTC+05:30)" }),
		).toBeInTheDocument();
		// The stored zone is among the others, once, and the device's is not.
		const otherValues = within(others)
			.getAllByRole("option")
			.map((option) => (option as HTMLOptionElement).value);
		expect(otherValues).toContain("Asia/Tokyo");
		expect(otherValues).toContain("Europe/Budapest");
		expect(otherValues).not.toContain("Asia/Kolkata");
		expect(otherValues).toEqual([...otherValues].sort());
		expect(timeZoneSelect()).toHaveValue("Asia/Tokyo");
	});

	it("is one flat list when the device reports no zone", () => {
		renderTab({ selectedTimeZone: "Europe/Budapest", detectedTimeZone: null });

		expect(
			within(timeZoneSelect()).queryByRole("group"),
		).not.toBeInTheDocument();
	});

	it("shows a dash, and no zone as chosen, when neither the server nor the device knows one", () => {
		renderTab({ selectedTimeZone: null, detectedTimeZone: null });

		expect(timeZoneSelect()).toHaveValue("");
		expect(
			within(timeZoneSelect()).getByRole("option", { name: "—" }),
		).toBeDisabled();
	});

	it("hands the chosen zone to the page", async () => {
		const onChangeTimeZone = vi.fn();
		renderTab({ selectedTimeZone: "Europe/Budapest", onChangeTimeZone });

		await fireEvent.change(timeZoneSelect(), {
			target: { value: "Asia/Tokyo" },
		});

		expect(onChangeTimeZone).toHaveBeenCalledTimes(1);
		expect(onChangeTimeZone).toHaveBeenCalledWith("Asia/Tokyo");
	});

	it("says it in Hungarian in a Hungarian interface", async () => {
		const { uiLanguage } = await import("$lib/stores/settings");
		uiLanguage.set("hu");
		try {
			renderTab({
				selectedTimeZone: "Asia/Tokyo",
				detectedTimeZone: "Asia/Kolkata",
			});

			expect(
				screen.getByRole("combobox", { name: "Időzóna" }),
			).toBeInTheDocument();
			expect(
				screen.getByText("Ebből tudja az AlfyAI, mennyi az idő nálad."),
			).toBeInTheDocument();
			expect(
				within(timeZoneSelect()).getByRole("group", { name: "Ez az eszköz" }),
			).toBeInTheDocument();
			expect(
				within(timeZoneSelect()).getByRole("group", { name: "Más időzónák" }),
			).toBeInTheDocument();
			expect(screen.queryByText("Time zone")).not.toBeInTheDocument();
		} finally {
			uiLanguage.set("en");
		}
	});
});

describe("SettingsProfileTab — the Read aloud card", () => {
	afterEach(() => {
		setReadAloudAvailable(false);
	});

	it("shows the Read aloud card after Preferences only when read aloud is on, and the same for the jump chip", async () => {
		renderTab();
		const nav = screen.getByRole("navigation", { name: "Jump to a section" });
		expect(document.getElementById("settings-section-read-aloud")).toBeNull();
		expect(within(nav).queryByRole("link", { name: /Read aloud/ })).toBeNull();
		setReadAloudAvailable(true);
		await waitFor(() =>
			expect(
				document.getElementById("settings-section-read-aloud"),
			).not.toBeNull(),
		);
		const card = document.getElementById("settings-section-read-aloud");
		expect(card?.previousElementSibling?.id).toBe(
			"settings-section-preferences",
		);
		expect(
			within(nav)
				.getAllByRole("link")
				.map((chip) => chip.getAttribute("href")),
		).toEqual([
			"#settings-section-account",
			"#settings-section-preferences",
			"#settings-section-read-aloud",
			"#settings-section-assistant",
			"#settings-section-data-privacy",
		]);
		expect(within(nav).getByRole("link", { name: /Read aloud/ })).toBeTruthy();
	});
});
