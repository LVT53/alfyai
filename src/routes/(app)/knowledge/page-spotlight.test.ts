// @vitest-environment jsdom
import { render, screen } from "@testing-library/svelte";
import type { Component } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubLayoutForSpotlight } from "$lib/actions/spotlight.test-helpers";
import {
	pendingSpotlight,
	requestSpotlight,
	spotlightRequest,
} from "$lib/stores/spotlight";

const mockPageState = vi.hoisted(() => ({
	page: {
		url: new URL("http://localhost/knowledge"),
		state: {},
	},
}));

vi.mock("$app/environment", () => ({
	browser: true,
	building: false,
	dev: false,
	version: "test",
}));

vi.mock("$app/navigation", () => ({
	goto: vi.fn(),
	invalidateAll: vi.fn(),
	replaceState: vi.fn(),
}));

vi.mock("$app/state", () => mockPageState);

import Page from "./+page.svelte";

function pageData() {
	return {
		library: {
			documents: [],
			results: [],
			workflows: [],
			query: "",
			sort: { key: "date" as const, direction: "desc" as const },
			pagination: { page: 1, pageSize: 20, totalItems: 0, totalPages: 0 },
		},
	};
}

const KnowledgePage = Page as unknown as Component<{
	data: ReturnType<typeof pageData>;
}>;

const ringing = () => [...document.querySelectorAll(".spotlight-ring")];

// The Feature Guide's Show me rings the Memory and Documents section links.
describe("Knowledge page — the guide's Show me", () => {
	let restoreLayout: () => void = () => undefined;

	beforeEach(() => {
		vi.clearAllMocks();
		mockPageState.page.url = new URL("http://localhost/knowledge");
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

	it("rings the Memory section when Show me asks for Memory", () => {
		requestSpotlight("knowledge.memory");

		render(KnowledgePage, { data: pageData() });

		expect(get(spotlightRequest)).toBeNull();
		vi.advanceTimersToNextFrame();
		const link = screen.getByRole("link", { name: /^Memory$/ });
		expect(ringing()).toEqual([link]);
		expect(vi.mocked(link.scrollIntoView).mock.contexts).toEqual([link]);
		// It is the other section that is open, and the ring is on the one asked for.
		expect(screen.getByRole("link", { name: "Documents" })).toHaveAttribute(
			"aria-current",
			"true",
		);
	});

	it("rings the Documents section when Show me asks for the Knowledge Base", () => {
		requestSpotlight("knowledge.library");

		render(KnowledgePage, { data: pageData() });

		expect(get(spotlightRequest)).toBeNull();
		vi.advanceTimersToNextFrame();
		const link = screen.getByRole("link", { name: "Documents" });
		expect(ringing()).toEqual([link]);
		expect(vi.mocked(link.scrollIntoView).mock.contexts).toEqual([link]);
	});

	it("leaves a request for another control waiting", () => {
		requestSpotlight("settings.data");

		render(KnowledgePage, { data: pageData() });
		vi.advanceTimersToNextFrame();

		expect(ringing()).toEqual([]);
		expect(pendingSpotlight(get(spotlightRequest))).toBe("settings.data");
	});
});
