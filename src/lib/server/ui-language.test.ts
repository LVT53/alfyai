import type { Cookies } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { readUiLanguage, writeUiLanguage } from "./ui-language";

describe("device interface language", () => {
	it.each([
		[undefined, "en"],
		["hu", "hu"],
		["en", "en"],
		["fr", "en"],
		["HU", "en"],
	])("reads %s as %s", (value, language) => {
		const cookies = { get: vi.fn(() => value) } as unknown as Cookies;
		expect(readUiLanguage(cookies)).toBe(language);
	});

	it("uses a persistent cookie shared across routes", () => {
		const set = vi.fn();
		writeUiLanguage({ set } as unknown as Cookies, "hu");
		expect(set).toHaveBeenCalledWith("alfyai-ui-language", "hu", {
			path: "/",
			maxAge: 31_536_000,
		});
	});
});
