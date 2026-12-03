// @vitest-environment jsdom
// @always-run: reads Header.svelte, viewport.svelte to check stylesheet rules
import { readFileSync } from "node:fs";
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

	it("stacks a project chat's two lines, the project above its title, and leaves a plain chat one line", async () => {
		const { rerender } = render(Header, {
			conversationId: "chat-1",
			conversationTitle: "Competitor pricing summary",
			projectId: "project-1",
			projectName: "Q3 market scan",
			projects: [{ id: "project-1", name: "Q3 market scan" }],
		});
		const trigger = screen.getByRole("button", { name: "Chat options" });
		const project = within(trigger).getByText("Q3 market scan");
		const title = within(trigger).getByText("Competitor pricing summary");
		// Line 1 is the project, line 2 the chat's title; each is cut with an
		// ellipsis (`truncate`) and says its whole text on hover.
		expect(project).toHaveClass("header-project", "truncate");
		expect(project).toHaveAttribute("title", "Q3 market scan");
		expect(title.closest("[title]")).toHaveAttribute(
			"title",
			"Competitor pricing summary",
		);
		expect(
			project.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
		).toBeTruthy();

		// The kit's button lays its children out in a row. jsdom paints no
		// component styles, so the rule that makes the two lines a column is read
		// as written (the phone header showed the project beside the title).
		const source = readFileSync(
			"src/lib/components/layout/Header.svelte",
			"utf8",
		);
		expect(source).toMatch(/\.header-title\s*\{[^}]*flex-direction:\s*column/);

		// A chat outside any project has the title line alone.
		await rerender({
			conversationId: "chat-1",
			conversationTitle: "Competitor pricing summary",
			projectId: null,
			projectName: null,
			projects: [{ id: "project-1", name: "Q3 market scan" }],
		});
		expect(trigger.querySelector(".header-project")).toBeNull();
		expect(trigger.querySelector(".header-title-line")).toHaveTextContent(
			"Competitor pricing summary",
		);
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
