// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/svelte";
import { tick } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubLayoutForSpotlight } from "$lib/actions/spotlight.test-helpers";
import type { ModelId } from "$lib/model-types";
import {
	pendingSpotlight,
	requestSpotlight,
	SPOTLIGHT_REQUEST_TTL_MS,
	spotlightRequest,
} from "$lib/stores/spotlight";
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

const ringing = () => [...document.querySelectorAll(".spotlight-ring")];

// The Feature Guide's Show me goes to Settings with a request waiting. Profile
// is the tab the page opens on, so its controls ring where they are drawn;
// Connections is a tab of its own, which the page has to bring forward before
// there is anything to ring.
describe("settings page — the guide's Show me", () => {
	let restoreLayout: () => void = () => undefined;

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
		// The ring waits one animation frame; the test steps it by hand.
		vi.useFakeTimers({
			toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
		});
		restoreLayout = stubLayoutForSpotlight();
		spotlightRequest.set(null);
	});

	afterEach(() => {
		cleanup();
		vi.unstubAllGlobals();
		restoreLayout();
		vi.useRealTimers();
		spotlightRequest.set(null);
		window.history.pushState(null, "", "/");
	});

	it("rings the mounted Connections marker on request", async () => {
		requestSpotlight("settings.connections");

		renderAt("/settings#connections");

		await waitFor(() => {
			expect(screen.getByTestId("connections-empty")).toBeInTheDocument();
		});
		expect(get(spotlightRequest)).toBeNull();
		vi.advanceTimersToNextFrame();
		expect(ringing()).toEqual([screen.getByTestId("connections-overview")]);
		expect(screen.getByTestId("two-step-row")).toBeInTheDocument();
	});

	it("rings Data & privacy without hiding Connections", async () => {
		requestSpotlight("settings.data");

		renderAt("/settings");
		await tick();

		expect(get(spotlightRequest)).toBeNull();
		vi.advanceTimersToNextFrame();
		expect(ringing()).toEqual([document.getElementById("privacy")]);
	});

	it("leaves an unrelated request waiting", async () => {
		requestSpotlight("knowledge.memory");

		renderAt("/settings");
		await tick();

		expect(pendingSpotlight(get(spotlightRequest))).toBe("knowledge.memory");
	});

	it("does not ring on ordinary entry", async () => {
		renderAt("/settings");
		await tick();

		vi.advanceTimersToNextFrame();
		expect(ringing()).toEqual([]);
	});

	it("does not ring a lapsed request", async () => {
		requestSpotlight(
			"settings.connections",
			Date.now() - SPOTLIGHT_REQUEST_TTL_MS - 1,
		);

		renderAt("/settings");
		await tick();

		vi.advanceTimersToNextFrame();
		expect(ringing()).toEqual([]);
	});

	it("does not take the request itself", async () => {
		// A Connections section with no layout (it is not on screen) leaves the
		// request where it is, and the page that brought the tab forward
		// does not take it in its place.
		const withLayout = Element.prototype.getClientRects;
		Element.prototype.getClientRects = function (this: Element) {
			return this.closest('[data-testid="connections-overview"]')
				? ([] as unknown as DOMRectList)
				: withLayout.call(this);
		};
		requestSpotlight("settings.connections");

		renderAt("/settings#connections");
		await waitFor(() => {
			expect(screen.getByTestId("connections-empty")).toBeInTheDocument();
		});

		expect(pendingSpotlight(get(spotlightRequest))).toBe(
			"settings.connections",
		);
		vi.advanceTimersToNextFrame();
		expect(ringing()).toEqual([]);
	});

	// The page's own deep links are older than the guide and stay as they were.
	it("keeps the #connections deep link, and rings nothing for it", async () => {
		renderAt("/settings#connections");

		await waitFor(() => {
			expect(screen.getByTestId("connections-empty")).toBeInTheDocument();
		});
		vi.advanceTimersToNextFrame();
		expect(ringing()).toEqual([]);
	});
});
