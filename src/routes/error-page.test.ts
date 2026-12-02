// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { uiLanguage } from "$lib/stores/settings";
import PublicError from "./+error.svelte";
import AppError from "./(app)/+error.svelte";

const mockPage = vi.hoisted(() => ({
	status: 404,
	error: {
		message: "private details",
		resource: undefined as string | undefined,
	},
	url: new URL("https://alfy.example/address?filter=recent"),
	data: {},
}));

vi.mock("$app/state", () => ({ page: mockPage }));

beforeEach(() => {
	mockPage.status = 404;
	mockPage.error.resource = undefined;
	uiLanguage.set("en");
});

describe("app error", () => {
	it.each([
		[
			undefined,
			"This page doesn't exist",
			"It may have moved, or the address has a typo.",
		],
		["chat", "This chat doesn't exist", "It may have been deleted."],
		["project", "This project doesn't exist", "It may have been deleted."],
	])("shows the matching 404 for %s", (resource, heading, message) => {
		mockPage.error.resource = resource;
		render(AppError);

		expect(screen.getByRole("heading", { name: heading })).toBeVisible();
		expect(screen.getByText(message)).toBeVisible();
		expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute(
			"href",
			"/",
		);
		expect(
			screen.queryByRole("link", { name: "Reload" }),
		).not.toBeInTheDocument();
		expect(screen.queryByText("private details")).not.toBeInTheDocument();
		expect(screen.queryByText("404")).not.toBeInTheDocument();
	});
});

describe("public error", () => {
	it("renders the public frame and uses the selected language", () => {
		mockPage.status = 500;
		uiLanguage.set("hu");
		render(PublicError);

		expect(screen.getByRole("main")).toContainElement(
			screen.getByRole("heading", { name: "Hiba történt" }),
		);
		expect(screen.getByRole("banner")).toBeVisible();
		expect(screen.getByRole("contentinfo")).toBeVisible();
		expect(screen.getByRole("link", { name: "Újratöltés" })).toHaveAttribute(
			"href",
			mockPage.url.href,
		);
		expect(screen.queryByText("private details")).not.toBeInTheDocument();
		expect(screen.queryByText("500")).not.toBeInTheDocument();
	});
});
