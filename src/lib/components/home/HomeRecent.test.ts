// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import { uiLanguage } from "$lib/stores/settings";
import HomeRecent from "./HomeRecent.svelte";

const NOW = 1_789_000_000;

function conversation(overrides: Record<string, unknown> = {}) {
	return {
		id: "c1",
		title: "Nextcloud folder clean-up plan",
		updatedAt: NOW - 2 * 3600,
		messageCount: 12,
		atlasFinished: false,
		...overrides,
	};
}

afterEach(() => {
	uiLanguage.set("en");
});

describe("HomeRecent", () => {
	it("searches all project chats, including the ones beyond the initial list", async () => {
		const recent = Array.from({ length: 22 }, (_, index) =>
			conversation({ id: String(index), title: `Chat ${index + 1}` }),
		);
		render(HomeRecent, { recent, nowSeconds: NOW });
		const showAll = screen.getByRole("button", { name: "Show all (22)" });
		expect(screen.queryByRole("link", { name: /Chat 22/ })).toBeNull();
		await fireEvent.click(showAll);
		expect(screen.getByRole("link", { name: /Chat 22/ })).toBeTruthy();
		await fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
		await fireEvent.input(screen.getByRole("searchbox"), {
			target: { value: "Chat 22" },
		});
		expect(screen.getAllByRole("link")).toHaveLength(1);
		expect(screen.getByRole("link", { name: /Chat 22/ })).toBeTruthy();
	});

	it("says when a conversation was last touched, in English", () => {
		uiLanguage.set("en");
		render(HomeRecent, { recent: [conversation()], nowSeconds: NOW });
		expect(screen.getByTestId("home-recent-line").textContent).toContain(
			"2 hours ago",
		);
	});

	it("says it in Hungarian when that is the UI language", () => {
		// The regression this pins: the line used to go through
		// $lib/utils/time's formatRelativeTime, which is hard-coded to en-US
		// and printed "2 hour ago" into a Hungarian page.
		uiLanguage.set("hu");
		render(HomeRecent, { recent: [conversation()], nowSeconds: NOW });
		const line = screen.getByTestId("home-recent-line").textContent ?? "";
		expect(line).toContain("2 órával ezelőtt");
		expect(line).not.toContain("ago");
	});
});
