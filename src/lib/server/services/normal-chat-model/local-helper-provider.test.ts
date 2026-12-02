import { afterEach, expect, it, vi } from "vitest";
import type { AdminConfigKey } from "$lib/server/config-store";
import { invalidLocalHelperSettings } from "./local-helper-provider";

const config = vi.hoisted(() => ({
	values: {} as Record<string, string>,
	resolve: vi.fn(),
}));

vi.mock("$lib/server/config-store", () => ({
	getConfig: () => ({
		hindsightAllowedUrls: ["http://host.docker.internal:8888"],
	}),
	getEnvDefaults: () => ({}),
	getResolvedAdminConfigValues: () => config.values,
}));

vi.mock("./index", () => ({
	resolveNormalChatModelRunProvider: config.resolve,
}));

afterEach(() => {
	config.values = {};
	config.resolve.mockReset();
});

it("refuses a URL-only edit when the effective registered title model still uses cloud", async () => {
	config.values.TITLE_GEN_MODEL = "provider:p:m";
	config.resolve.mockResolvedValue({
		baseUrl: "https://cloud.example.invalid/v1",
	});
	const changes = new Map<AdminConfigKey, string>([
		["TITLE_GEN_URL", "http://127.0.0.1:8133/v1"],
	]);
	await expect(invalidLocalHelperSettings(changes)).resolves.toEqual([
		"TITLE_GEN_URL",
	]);
});

it("requires the native admission gateway and accepts its Docker address", async () => {
	config.values.HINDSIGHT_URL = "http://host.docker.internal:8888";
	const changes = new Map<AdminConfigKey, string>([
		["HINDSIGHT_CURATION_MODEL", "provider:p:m"],
	]);
	config.resolve.mockResolvedValueOnce({
		baseUrl: "http://host.docker.internal:8888/v1",
	});
	config.resolve.mockResolvedValueOnce({
		baseUrl: "http://host.docker.internal:8888/ext/alfyai/inference/v1",
	});
	await expect(invalidLocalHelperSettings(changes)).resolves.toEqual([
		"HINDSIGHT_CURATION_MODEL",
	]);
	await expect(invalidLocalHelperSettings(changes)).resolves.toEqual([]);
});
