// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, it } from "vitest";
import { uiLanguage } from "$lib/stores/settings";
import HomeRunning from "./HomeRunning.svelte";

const NOW = 1_789_000_000;

afterEach(() => {
	uiLanguage.set("en");
});

describe("HomeRunning", () => {
	it("counts the running job's elapsed time in the UI language", () => {
		uiLanguage.set("hu");
		render(HomeRunning, {
			nowSeconds: NOW,
			running: {
				id: "j1",
				kind: "atlas" as const,
				conversationId: "c9",
				title: "Hungarian EV charging subsidies",
				phase: "Kutatás",
				progressPercent: 58,
				startedAt: NOW - 360,
			},
		});
		const line = screen.getByTestId("home-running-line").textContent ?? "";
		expect(line).toContain("6 perc");
		expect(line).toContain("Kutatás");
	});
});
