import { describe, expect, it } from "vitest";
import connectionsDict from "./connections";

describe("connections i18n dictionary", () => {
	it("has an en key for every hu key and vice versa", () => {
		const enKeys = Object.keys(connectionsDict.en).sort();
		const huKeys = Object.keys(connectionsDict.hu).sort();

		expect(enKeys).toEqual(huKeys);
	});

	it("has no empty translations", () => {
		for (const [key, value] of Object.entries(connectionsDict.en)) {
			expect(value.trim(), `en.${key}`).not.toBe("");
		}
		for (const [key, value] of Object.entries(connectionsDict.hu)) {
			expect(value.trim(), `hu.${key}`).not.toBe("");
		}
	});

	it("every key is namespaced under connections.", () => {
		for (const key of Object.keys(connectionsDict.en)) {
			expect(key.startsWith("connections.")).toBe(true);
		}
	});

	it("names AlfyAI's server in both privacy descriptions", () => {
		expect(connectionsDict.en["connections.locality.summary"]).toContain(
			"AlfyAI’s server",
		);
		expect(connectionsDict.hu["connections.locality.summary"]).toContain(
			"AlfyAI szerverén",
		);
	});

	it("no locality string uses internal-only terms (Option A/Option C/locality guard)", () => {
		const forbidden = /option a|option c|locality guard/i;
		for (const [key, value] of Object.entries(connectionsDict.en)) {
			if (!key.startsWith("connections.locality.")) continue;
			expect(value, `en.${key}`).not.toMatch(forbidden);
		}
		for (const [key, value] of Object.entries(connectionsDict.hu)) {
			if (!key.startsWith("connections.locality.")) continue;
			expect(value, `hu.${key}`).not.toMatch(forbidden);
		}
	});
});
