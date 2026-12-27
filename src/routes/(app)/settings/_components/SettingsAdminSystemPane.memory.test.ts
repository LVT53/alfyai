// @vitest-environment jsdom
import {
	fireEvent,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/svelte";
import { expect, it, vi } from "vitest";
import type { MemoryHealthReport } from "$lib/memory-health-types";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$lib/client/api/admin", () => ({
	fetchAdminSystemSkills: vi.fn(async () => []),
	fetchPersonalityProfiles: vi.fn(async () => []),
	fetchProviderList: vi.fn(async () => []),
	fetchProviderModels: vi.fn(async () => []),
}));
vi.mock("$lib/client/api/admin-system-health", () => ({
	fetchAdminConfigOverrideMeta: vi.fn(async () => ({})),
}));
vi.mock("$lib/client/api/admin-memory-health", () => ({
	fetchMemoryHealth: vi.fn(
		async (): Promise<MemoryHealthReport> => ({
			generatedAt: "2026-12-27T12:00:00.000Z",
			overall: {
				needsAttention: 0,
				waiting: 0,
				failed: 0,
				setAside: 0,
				oldestWaitingAt: null,
				worker: { on: false, restoreHold: false, draining: false },
				notLearning: { paused: 0, notOnHindsight: 0 },
				deletedAccounts: { waiting: 0, late: 0, failed: 0 },
			},
			accounts: [],
		}),
	),
	fetchHindsightStatus: vi.fn(() => new Promise(() => {})),
}));

import { fetchMemoryHealth } from "$lib/client/api/admin-memory-health";
import SettingsAdminSystemPane from "./SettingsAdminSystemPane.svelte";
import { SYSTEM_PAGE_IDS } from "./system/pages";

it("has Memory right before Diagnostics, asks nothing until it is opened, and leads to the setting that is off", async () => {
	expect(SYSTEM_PAGE_IDS.slice(-2)).toEqual(["memory", "diagnostics"]);
	const onSelect = vi.fn();
	const pane = render(SettingsAdminSystemPane, {
		adminConfig: {},
		envDefaults: {},
		availableModels: [],
		onSaveAdminConfig: vi.fn(),
		onSelect,
	});
	expect(fetchMemoryHealth).not.toHaveBeenCalled();

	await pane.rerender({ current: "memory" });
	const headline = await screen.findByTestId("memory-headline");
	await fireEvent.click(
		within(headline).getByRole("button", { name: "Open the setting" }),
	);
	await waitFor(() => expect(onSelect).toHaveBeenCalledWith("advanced"));
});
