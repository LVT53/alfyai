// @vitest-environment jsdom
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import type {
	SystemSkillSummary,
	UserSkill,
	UserSkillVariant,
} from "$lib/client/api/skills";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmation, settleConfirmation } from "$lib/client/confirm-dialog";
import { clearToasts, toasts } from "$lib/stores/toast";
import UserSkillsSettingsSurface from "./UserSkillsSettingsSurface.svelte";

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
	createUserSkill,
	createUserSkillVariant,
	deleteUserSkill,
	fetchSystemSkillSummaries,
	fetchUserSkills,
	fetchUserSkillVariants,
	updateUserSkill,
} from "$lib/client/api/skills";

const existingSkill: UserSkill = {
	id: "skill-1",
	ownership: "user",
	displayName: "Meeting critic",
	description: "Reviews meeting notes.",
	instructions: "Review notes.",
	activationExamples: ["review these notes"],
	enabled: true,
	durationPolicy: "next_message",
	questionPolicy: "none",
	notesPolicy: "none",
	sourceScope: "current_conversation",
	creationSource: "user_created",
	version: 1,
	createdAt: 1,
	updatedAt: 1,
};

const helper: SystemSkillSummary = {
	...existingSkill,
	id: "system:research",
	ownership: "system",
	skillKind: "skill_pack",
	displayName: "Research Helper",
	description: "Helps with research.",
	published: true,
};
const variant: UserSkillVariant = {
	...existingSkill,
	id: "variant-1",
	skillKind: "skill_variant",
	baseSkillId: helper.id,
	baseSkillVersion: helper.version,
	baseSkillDisplayName: helper.displayName,
	displayName: "My Research Helper",
};

async function chooseOption(name: string, action: string) {
	await fireEvent.click(
		await screen.findByRole("button", { name: `Options for ${name}` }),
	);
	await fireEvent.click(await screen.findByRole("menuitem", { name: action }));
}

describe("UserSkillsSettingsSurface", () => {
	beforeEach(() => {
		vi.resetAllMocks();
		vi.mocked(fetchUserSkills).mockResolvedValue([]);
		vi.mocked(fetchUserSkillVariants).mockResolvedValue([]);
		vi.mocked(fetchSystemSkillSummaries).mockResolvedValue([]);
	});

	afterEach(() => {
		settleConfirmation(false);
		window.dispatchEvent(new Event("pagehide"));
		clearToasts();
		vi.useRealTimers();
	});

	it("shows the list first and opens New skill in a dialog", async () => {
		render(UserSkillsSettingsSurface);
		expect(screen.getByText("Loading skills...")).toBeInTheDocument();
		expect(await screen.findByText("No skills yet")).toBeInTheDocument();
		expect(screen.queryByRole("dialog")).toBeNull();

		await fireEvent.click(screen.getByRole("button", { name: "New skill" }));
		const dialog = within(screen.getByRole("dialog", { name: "New skill" }));
		await fireEvent.click(dialog.getByRole("button", { name: "Save skill" }));
		expect(dialog.getByRole("alert")).toHaveTextContent(
			"Display name is required.",
		);
		expect(createUserSkill).not.toHaveBeenCalled();

		await fireEvent.click(dialog.getByRole("button", { name: "More options" }));
		expect(dialog.getByLabelText("Before acting")).toBeVisible();
		expect(dialog.getByLabelText("What it can read")).toBeVisible();
	});

	it("opens the personal skill named by the deep link", async () => {
		vi.mocked(fetchUserSkills).mockResolvedValue([existingSkill]);
		render(UserSkillsSettingsSurface, { skillId: existingSkill.id });
		const dialog = within(
			await screen.findByRole("dialog", { name: "Edit skill" }),
		);
		expect(dialog.getByLabelText("Display name")).toHaveValue("Meeting critic");
		expect(dialog.getByLabelText("Instructions")).toHaveValue("Review notes.");
	});

	it("keeps the editor closed when the address names a missing skill", async () => {
		vi.mocked(fetchUserSkills).mockResolvedValue([existingSkill]);
		render(UserSkillsSettingsSurface, { skillId: "someone-else" });
		expect(
			await screen.findByRole("button", { name: "Edit Meeting critic" }),
		).toBeVisible();
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("does not fetch or offer creation when skills are off", () => {
		render(UserSkillsSettingsSurface, { skillsEnabled: false });
		expect(
			screen.getByText("Skills are disabled by your workspace administrator."),
		).toBeVisible();
		expect(screen.queryByRole("button", { name: "New skill" })).toBeNull();
		expect(fetchUserSkills).not.toHaveBeenCalled();
		expect(fetchUserSkillVariants).not.toHaveBeenCalled();
		expect(fetchSystemSkillSummaries).not.toHaveBeenCalled();
	});

	it("shows a plain load error and retries the list", async () => {
		vi.mocked(fetchUserSkills).mockRejectedValueOnce(
			new Error("SERVER_ERROR_42"),
		);
		render(UserSkillsSettingsSurface);
		expect(await screen.findByRole("alert")).toHaveTextContent(
			"Couldn’t load your skills.",
		);
		expect(screen.queryByText("SERVER_ERROR_42")).toBeNull();

		await fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(await screen.findByText("No skills yet")).toBeVisible();
	});

	it("keeps the draft and retries a failed save", async () => {
		vi.mocked(createUserSkill)
			.mockRejectedValueOnce(new Error("SERVER_ERROR_42"))
			.mockResolvedValueOnce(existingSkill);
		render(UserSkillsSettingsSurface);
		await screen.findByText("No skills yet");
		await fireEvent.click(screen.getByRole("button", { name: "New skill" }));
		const dialog = within(screen.getByRole("dialog", { name: "New skill" }));
		await fireEvent.input(dialog.getByLabelText("Display name"), {
			target: { value: "Meeting critic" },
		});
		await fireEvent.input(dialog.getByLabelText("Instructions"), {
			target: { value: "Review notes." },
		});
		await fireEvent.click(dialog.getByRole("button", { name: "Save skill" }));
		expect(await dialog.findByRole("alert")).toHaveTextContent(
			"Couldn’t save this skill.",
		);
		expect(screen.queryByText("SERVER_ERROR_42")).toBeNull();
		expect(dialog.getByLabelText("Instructions")).toHaveValue("Review notes.");

		await fireEvent.click(dialog.getByRole("button", { name: "Try again" }));
		expect(createUserSkill).toHaveBeenLastCalledWith(
			expect.objectContaining({
				displayName: "Meeting critic",
				instructions: "Review notes.",
			}),
		);
		expect(
			await screen.findByRole("button", { name: "Edit Meeting critic" }),
		).toBeVisible();
	});

	it("makes a personal version without offering a helper switch", async () => {
		vi.mocked(fetchSystemSkillSummaries).mockResolvedValue([helper]);
		vi.mocked(createUserSkillVariant).mockResolvedValue(variant);
		render(UserSkillsSettingsSurface);
		const builtIn = within(
			await screen.findByRole("region", { name: "Built-in helpers" }),
		);
		expect(builtIn.queryByRole("switch")).toBeNull();
		await fireEvent.click(
			builtIn.getByRole("button", {
				name: "Make my version of Research Helper",
			}),
		);
		const dialog = within(
			screen.getByRole("dialog", { name: "Make my version" }),
		);
		expect(dialog.getByLabelText("Display name")).toHaveValue(
			"My Research Helper",
		);
		await fireEvent.input(dialog.getByLabelText("Additional instructions"), {
			target: { value: "Keep it brief." },
		});
		await fireEvent.click(dialog.getByRole("button", { name: "Save skill" }));
		expect(createUserSkillVariant).toHaveBeenCalledWith(
			expect.objectContaining({
				baseSkillId: helper.id,
				displayName: "My Research Helper",
				instructions: "Keep it brief.",
			}),
		);
		expect(createUserSkill).not.toHaveBeenCalled();
		expect(
			await screen.findByRole("switch", { name: "My Research Helper" }),
		).toBeVisible();
	});

	it("toggles a personal skill and duplicates it from the menu", async () => {
		vi.mocked(fetchUserSkills).mockResolvedValue([existingSkill]);
		vi.mocked(updateUserSkill).mockResolvedValue({
			...existingSkill,
			enabled: false,
		});
		vi.mocked(createUserSkill).mockResolvedValue({
			...existingSkill,
			id: "copy",
			displayName: "Meeting critic (copy)",
			enabled: false,
		});
		render(UserSkillsSettingsSurface);

		const switchButton = await screen.findByRole("switch", {
			name: "Meeting critic",
		});
		await fireEvent.click(switchButton);
		expect(updateUserSkill).toHaveBeenCalledWith(existingSkill.id, {
			enabled: false,
		});
		await waitFor(() =>
			expect(switchButton).toHaveAttribute("aria-checked", "false"),
		);

		await chooseOption("Meeting critic", "Duplicate");
		expect(createUserSkill).toHaveBeenCalledWith(
			expect.objectContaining({
				displayName: "Meeting critic (copy)",
				instructions: "Review notes.",
				enabled: false,
			}),
		);
		expect(
			await screen.findByRole("switch", { name: "Meeting critic (copy)" }),
		).toBeVisible();
	});

	it("confirms, offers eight seconds to undo, and only then deletes", async () => {
		vi.mocked(fetchUserSkills).mockResolvedValue([existingSkill]);
		vi.mocked(deleteUserSkill).mockResolvedValue(undefined);
		render(UserSkillsSettingsSurface);
		await chooseOption("Meeting critic", "Delete");
		expect(get(confirmation)?.title).toBe("Delete Meeting critic?");
		expect(deleteUserSkill).not.toHaveBeenCalled();

		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		settleConfirmation(true);
		await vi.advanceTimersByTimeAsync(0);
		const [toast] = get(toasts);
		expect(toast?.message).toBe("Skill deleted.");
		expect(toast?.actionLabel).toBe("Undo");
		await vi.advanceTimersByTimeAsync(7_999);
		expect(deleteUserSkill).not.toHaveBeenCalled();
		toast?.onAction?.();

		vi.useRealTimers();
		await chooseOption("Meeting critic", "Delete");
		expect(get(confirmation)?.title).toBe("Delete Meeting critic?");
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		settleConfirmation(true);
		await vi.advanceTimersByTimeAsync(0);
		await vi.advanceTimersByTimeAsync(8_000);
		expect(deleteUserSkill).toHaveBeenCalledOnce();
		expect(deleteUserSkill).toHaveBeenCalledWith(
			existingSkill.id,
			undefined,
			true,
		);
	});
});
