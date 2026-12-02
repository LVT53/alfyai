// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalyticsResponse } from "$lib/client/api/settings";
import type { ModelId } from "$lib/model-types";
import SettingsPage from "./+page.svelte";
import type { PageData, PageProps } from "./$types";

// vi.hoisted runs before vi.mock factories so the fixture can be referenced
// safely inside the hoisted mock below (avoids TDZ on top-level consts).
const { analyticsFixture } = vi.hoisted(() => {
	const fixture = {
		availableMonths: ["2026-06"],
		personal: {
			byModel: [],
			byProvider: [],
			totalMessages: 5,
			avgGenerationMs: 1000,
			totalTokens: 500,
			promptTokens: 400,
			cachedInputTokens: 0,
			outputTokens: 100,
			reasoningTokens: 0,
			totalCostUsd: 1,
			favoriteModel: "model1",
			chatCount: 2,
		},
		system: {
			byModel: [],
			byProvider: [],
			totalMessages: 50,
			avgGenerationMs: 1000,
			totalTokens: 5000,
			promptTokens: 4000,
			cachedInputTokens: 0,
			outputTokens: 1000,
			reasoningTokens: 0,
			totalCostUsd: 10,
			totalUsers: 3,
			totalConversations: 9,
		},
		perUser: [],
		systemAvailableMonths: ["2026-06"],
	};
	return { analyticsFixture: fixture as unknown as AnalyticsResponse };
});

const mockPage = vi.hoisted(() => ({
	url: new URL("http://localhost/settings"),
}));
vi.mock("$app/state", () => ({ page: mockPage }));

vi.mock("$app/navigation", () => ({
	goto: vi.fn(),
	invalidate: vi.fn(),
}));

vi.mock("$lib/client/api/admin", async (importOriginal) => {
	const actual = await importOriginal<typeof import("$lib/client/api/admin")>();
	return {
		...actual,
		fetchAdminUsers: vi.fn().mockResolvedValue([]),
		fetchPublicPersonalityProfiles: vi.fn().mockResolvedValue([]),
		fetchPersonalityProfiles: vi.fn().mockResolvedValue([]),
		fetchProviderList: vi.fn().mockResolvedValue([]),
		fetchProviderModels: vi.fn().mockResolvedValue([]),
	};
});

vi.mock("$lib/client/api/settings", async (importOriginal) => {
	const actual =
		await importOriginal<typeof import("$lib/client/api/settings")>();
	return {
		...actual,
		fetchAnalytics: vi.fn().mockResolvedValue(analyticsFixture),
		updateUserPreferences: vi.fn().mockResolvedValue(undefined),
	};
});

function buildPageData(role: "user" | "admin") {
	return {
		userSettings: {
			id: role === "admin" ? "admin-1" : "user-1",
			email: role === "admin" ? "admin@example.com" : "user@example.com",
			name: role === "admin" ? "Admin" : "User",
			role,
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
}

function renderPage(role: "user" | "admin", path = "/settings") {
	cleanup();
	mockPage.url = new URL(path, "http://localhost");
	render(SettingsPage, {
		data: buildPageData(role) as unknown as PageData,
		params: {},
		form: null,
	} as unknown as PageProps);
}

describe("Settings section index", () => {
	beforeEach(() => {
		vi.stubGlobal("requestIdleCallback", (callback: IdleRequestCallback) =>
			setTimeout(() =>
				callback({ didTimeout: false, timeRemaining: () => 10 }),
			),
		);
		vi.stubGlobal("cancelIdleCallback", clearTimeout);
	});
	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
	});

	it("mounts one page in section order for members", () => {
		renderPage("user");
		const nav = screen.getByRole("navigation", { name: "Settings sections" });
		expect(
			within(nav)
				.getAllByRole("link")
				.map((link) => link.getAttribute("href")),
		).toEqual([
			"#account",
			"#preferences",
			"#assistant",
			"#activity",
			"#connections",
			"#privacy",
		]);
		expect(document.querySelectorAll("[data-section]")).toHaveLength(6);
		expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
	});

	it("ends with a link to the standalone admin page for admins", () => {
		renderPage("admin");
		const nav = screen.getByRole("navigation", { name: "Settings sections" });
		expect(within(nav).getAllByRole("link").at(-1)).toHaveAttribute(
			"href",
			"/admin",
		);
	});

	it("can open the existing personal activity view from its section", async () => {
		renderPage("user");
		await fireEvent.click(screen.getByTestId("activity-open"));
		await waitFor(() =>
			expect(screen.getByText("Messages sent")).toBeInTheDocument(),
		);
	});
});
