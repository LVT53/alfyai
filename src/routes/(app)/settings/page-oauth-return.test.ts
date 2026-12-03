// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ModelId } from "$lib/model-types";
import { clearToasts, toasts } from "$lib/stores/toast";
import SettingsPage from "./+page.svelte";
import type { PageData, PageProps } from "./$types";

vi.mock("$app/state", () => ({
	page: {
		get url() {
			return new URL(window.location.href);
		},
		state: {},
	},
}));

vi.mock("$app/navigation", () => ({
	onNavigate: vi.fn(),
	afterNavigate: vi.fn(),
	goto: vi.fn(),
	invalidate: vi.fn(),
	replaceState: (url: URL) => window.history.replaceState(null, "", url),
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
	};
});

vi.mock("$lib/client/api/connections", () => ({
	fetchConnections: vi.fn().mockResolvedValue([]),
	fetchLocality: vi.fn().mockResolvedValue({ localDistill: false }),
	updateConnection: vi.fn(),
	disconnectConnection: vi.fn(),
}));

import { fetchConnections } from "$lib/client/api/connections";

const mockFetchConnections = fetchConnections as ReturnType<typeof vi.fn>;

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

function renderAt(url: string) {
	window.history.pushState(null, "", url);
	return render(SettingsPage, {
		data: pageData as unknown as PageData,
		params: {},
		form: null,
	} as unknown as PageProps);
}

describe("settings page OAuth return handling", () => {
	beforeEach(() => {
		vi.stubGlobal("requestIdleCallback", (callback: IdleRequestCallback) =>
			setTimeout(() =>
				callback({ didTimeout: false, timeRemaining: () => 10 }),
			),
		);
		vi.stubGlobal("cancelIdleCallback", clearTimeout);
		vi.clearAllMocks();
		mockFetchConnections.mockResolvedValue([]);
		window.history.pushState(null, "", "/settings");
		clearToasts();
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		clearToasts();
	});

	it("switches to the Connections section, refetches, shows a success toast (no inline duplicate), and clears the query params on ?connected=", async () => {
		renderAt("/settings?connected=google#connections");

		await waitFor(() => {
			expect(get(toasts)).toContainEqual(
				expect.objectContaining({
					type: "success",
					message: "Connected to Google.",
				}),
			);
		});
		await waitFor(() => {
			expect(mockFetchConnections).toHaveBeenCalled();
		});
		expect(await screen.findByTestId("connections-empty")).toBeInTheDocument();
		expect(screen.queryByText("Connected to Google.")).not.toBeInTheDocument();
		expect(window.location.search).toBe("");
		expect(window.location.hash).toBe("#connections");
	});

	it("switches to the Connections section and shows a translated error toast on ?error=", async () => {
		renderAt("/settings?error=google_oauth_denied#connections");

		await waitFor(() => {
			expect(get(toasts)).toContainEqual(
				expect.objectContaining({
					type: "error",
					message:
						"Couldn't connect: You declined the Google permission request.",
				}),
			);
		});
		expect(await screen.findByTestId("connections-empty")).toBeInTheDocument();
		expect(window.location.search).toBe("");
		expect(window.location.hash).toBe("#connections");
	});

	it("falls back to the generic reason for an unrecognized error code", async () => {
		renderAt("/settings?error=something_weird#connections");

		await waitFor(() => {
			expect(get(toasts)).toContainEqual(
				expect.objectContaining({
					type: "error",
					message: "Couldn't connect: Please try again.",
				}),
			);
		});
	});

	it("clears only the params it consumed, preserving unrelated query params", async () => {
		renderAt("/settings?debug=1&connected=google&ref=email#connections");

		await waitFor(() => {
			expect(get(toasts)).toContainEqual(
				expect.objectContaining({
					type: "success",
					message: "Connected to Google.",
				}),
			);
		});

		const params = new URLSearchParams(window.location.search);
		expect(window.location.hash).toBe("#connections");
		expect(params.get("connected")).toBeNull();
		expect(params.get("error")).toBeNull();
		expect(params.get("debug")).toBe("1");
		expect(params.get("ref")).toBe("email");
	});

	it("does nothing special for a bare #connections (existing deep link)", async () => {
		renderAt("/settings#connections");

		expect(await screen.findByTestId("connections-empty")).toBeInTheDocument();
		expect(get(toasts)).toHaveLength(0);
	});
});
