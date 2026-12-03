// @vitest-environment jsdom
// @always-run: reads the standalone error document served by SvelteKit.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

const template = readFileSync("src/error.html", "utf8");

function parseFallback() {
	return new DOMParser().parseFromString(template, "text/html");
}

describe("static SvelteKit fallback", () => {
	it("offers both languages and a same-address reload with JavaScript disabled", () => {
		const doc = parseFallback();
		expect(doc.querySelector('main [lang="en"] h1')?.textContent).toBe(
			"Something went wrong",
		);
		expect(doc.querySelector('main [lang="hu"] h1')?.textContent).toBe(
			"Hiba történt",
		);
		expect(doc.querySelector("main a")?.getAttribute("href")).toBe("");
		expect(doc.querySelector("script[src], link[rel=stylesheet]")).toBeNull();
		expect(template).not.toContain("%sveltekit.error.message%");
	});

	it.each([
		["hu-HU", "", "hu"],
		["en-IE", "", "en"],
		["en-IE", "?lang=hu", "hu"],
	])(
		"selects the browser language %s with query %s",
		(language, query, expected) => {
			const doc = parseFallback();
			const script = doc.querySelector("script")?.textContent;
			if (!script) throw new Error("Missing the fallback's language script");
			runInNewContext(script, {
				document: doc,
				location: { search: query },
				navigator: { languages: [language] },
			});
			expect(doc.documentElement.lang).toBe(expected);
			expect(doc.documentElement.dataset.lang).toBe(expected);
		},
	);
});
