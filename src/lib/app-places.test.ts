import { describe, expect, it } from "vitest";
import {
	APP_PLACES,
	appPlacePath,
	CAMPAIGN_ACTION_PATHS,
	SPOTLIGHT_IDS,
} from "./app-places";

describe("app places", () => {
	it("gives every place one same-origin path", () => {
		for (const { path } of Object.values(APP_PLACES)) {
			expect(path.startsWith("/") && !path.startsWith("//")).toBe(true);
		}
	});

	it("derives the campaign paths from the places marked for campaigns", () => {
		expect(CAMPAIGN_ACTION_PATHS).toEqual([
			"/",
			"/chat",
			"/knowledge",
			"/settings",
			"/settings/profile",
			"/settings/admin",
		]);
	});

	it("gives the path of a place by its id", () => {
		expect(appPlacePath("home")).toBe("/");
		expect(appPlacePath("knowledgeMemory")).toBe("/knowledge?tab=memory");
		expect(appPlacePath("guide")).toBe("/guide");
	});

	it("registers every named spotlight target exactly once", () => {
		const expected = new Set([
			"composer.thinking",
			"composer.attach",
			"composer.room",
			"composer.model",
			"composer.library",
			"composer.atlas",
			"home.incognito",
			"home.home",
			"sidebar.search",
			"sidebar.projects",
			"knowledge.library",
			"knowledge.memory",
			"settings.instructions",
			"settings.style",
			"settings.language",
			"settings.skills",
			"settings.pictures",
			"settings.sendWithEnter",
			"settings.twoStep",
			"settings.data",
			"settings.activity",
			"settings.connections",
			"settings.readAloud",
		]);

		expect(new Set(SPOTLIGHT_IDS)).toEqual(expected);
		expect(SPOTLIGHT_IDS).toHaveLength(expected.size);
	});
});
