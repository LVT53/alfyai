// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, describe, expect, it, vi } from "vitest";
import { uiLanguage } from "$lib/stores/settings";
import {
	landingIncognitoArmed,
	landingIncognitoArmVisible,
	sidebarOpen,
} from "$lib/stores/ui";
import Header from "./Header.svelte";

vi.mock("$app/state", () => ({
	page: { url: new URL("https://alfyai.test/"), status: 200 },
}));

vi.mock("$lib/utils/viewport.svelte", async (importOriginal) => ({
	...(await importOriginal<typeof import("$lib/utils/viewport.svelte")>()),
	isPhoneViewport: () => true,
}));

vi.mock("$lib/utils/motion", async (importOriginal) => ({
	...(await importOriginal<typeof import("$lib/utils/motion")>()),
	reducedMotionAware: () => () => ({ duration: 0 }),
}));

const mutations = vi.hoisted(() => ({
	renameConversation: vi.fn(),
	moveConversationToProject: vi.fn(),
	toggleConversationSidebarPin: vi.fn(),
}));

vi.mock("$lib/stores/conversations", async (importOriginal) => ({
	...(await importOriginal<typeof import("$lib/stores/conversations")>()),
	...mutations,
}));

afterEach(() => {
	uiLanguage.set("en");
	sidebarOpen.set(false);
	landingIncognitoArmVisible.set(false);
	landingIncognitoArmed.set(false);
});

describe("phone header", () => {
	it("has the drawer toggle and shared incognito arm on Home", async () => {
		sidebarOpen.set(false);
		landingIncognitoArmVisible.set(true);
		render(Header);

		const header = screen.getByRole("banner");
		expect(within(header).getAllByRole("button")).toHaveLength(2);
		expect(within(header).getByTestId("mobile-home-mark")).toBeInTheDocument();

		await fireEvent.click(
			screen.getByRole("button", { name: "Toggle sidebar" }),
		);
		expect(get(sidebarOpen)).toBe(true);
		await fireEvent.click(screen.getByTestId("incognito-arm-phone"));
		expect(get(landingIncognitoArmed)).toBe(true);
		await fireEvent.click(screen.getByTestId("incognito-arm-phone"));
		expect(get(landingIncognitoArmed)).toBe(false);
	});

	it("opens the localized sheet and can pin a chat", async () => {
		uiLanguage.set("hu");
		render(Header, {
			conversationId: "chat-1",
			conversationTitle: "Beszélgetés címe",
			projectId: "project-1",
			projectName: "Projekt neve",
			projects: [{ id: "project-1", name: "Projekt neve" }],
		});
		const title = screen.getByRole("button", {
			name: "Beszélgetés beállításai",
		});
		expect(title).toHaveAccessibleDescription(
			"Projekt neve · Beszélgetés címe",
		);
		await fireEvent.click(title);
		const sheet = screen.getByRole("dialog", {
			name: "Beszélgetés beállításai",
		});
		const rows = within(sheet).getAllByRole("menuitem");
		expect(rows.map((row) => row.textContent?.trim())).toHaveLength(4);
		await fireEvent.click(rows[2]);
		expect(mutations.toggleConversationSidebarPin).toHaveBeenCalledWith(
			"chat-1",
			true,
		);
		expect(title).toHaveFocus();
	});

	it("renames a chat inline and returns focus to the title", async () => {
		render(Header, { conversationId: "chat-1", conversationTitle: "Original" });
		await fireEvent.click(screen.getByRole("button", { name: "Chat options" }));
		await fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
		const field = screen.getByRole("textbox", { name: "Rename" });
		expect(field).toHaveFocus();
		expect(field).toHaveValue("Original");
		await fireEvent.input(field, { target: { value: "  Renamed  " } });
		await fireEvent.click(screen.getByRole("button", { name: "Save" }));
		expect(mutations.renameConversation).toHaveBeenCalledWith(
			"chat-1",
			"Renamed",
		);
		expect(screen.getByRole("button", { name: "Chat options" })).toHaveFocus();
	});
});
