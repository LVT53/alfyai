// @vitest-environment jsdom
import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";
import { degradedToolLabels } from "$lib/client/degraded-capabilities";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";

afterEach(() => uiLanguage.set("en"));

describe("degradedToolLabels", () => {
	it("names make_image in both languages, lower-case for the banner sentence", () => {
		const degraded = [{ tool: "make_image", backend: "ComfyUI", since: "" }];
		uiLanguage.set("en");
		expect(degradedToolLabels(degraded, get(t))).toEqual(["making pictures"]);
		uiLanguage.set("hu");
		expect(degradedToolLabels(degraded, get(t))).toEqual(["képkészítés"]);
	});

	it.each([
		["en", ["running calculations", "reading documents", "another tool"]],
		["hu", ["számítások futtatása", "dokumentumok olvasása", "egyéb eszköz"]],
	] as const)(
		"names degraded tools in %s without exposing tool identifiers",
		(language, expected) => {
			uiLanguage.set(language);
			const degraded = [
				"run_python",
				"document_extraction",
				"mystery_1",
				"mystery_2",
			].map((tool) => ({ tool, backend: "", since: "" }));
			expect(degradedToolLabels(degraded, get(t))).toEqual(expected);
		},
	);
});
