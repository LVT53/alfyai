// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// tailwind.config.ts names the project's spacing scale xs, sm, md, lg, xl and
// 2xl, and those are also Tailwind's own size names. Where both exist the
// utility reads the spacing token, so `max-w-xl` is `max-width: var(--space-xl)`
// (32px), not 36rem, and a dialog given it collapses to a 50px sliver with its
// form squeezed to nothing (the Models & providers editor did exactly that).
// `max-w-3xl` and up are not in the spacing scale and still mean what they say.
//
// A size is written as a value (`max-w-[36rem]`) or as a name above 2xl.
const SHADOWED_SIZE = /(?<![\w-])max-w-(xs|sm|md|lg|xl|2xl)(?![\w-])/g;

const srcDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function svelteFiles(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return svelteFiles(path);
		return entry.name.endsWith(".svelte") ? [path] : [];
	});
}

describe("size class names the spacing scale also owns", () => {
	it("the pattern finds the one that broke the model editor", () => {
		expect('maxWidthClass="max-w-xl"'.match(SHADOWED_SIZE)).toEqual([
			"max-w-xl",
		]);
		expect('class="max-w-2xl p-4"'.match(SHADOWED_SIZE)).toEqual(["max-w-2xl"]);
		expect(
			'class="max-w-3xl max-w-[36rem] max-w-prose"'.match(SHADOWED_SIZE),
		).toBeNull();
	});

	it("no component asks for a max-width by one of those names", () => {
		const offenders = svelteFiles(srcDir).flatMap((file) =>
			(readFileSync(file, "utf8").match(SHADOWED_SIZE) ?? []).map(
				(name) => `${file.slice(srcDir.length + 1)}: ${name}`,
			),
		);

		expect(offenders).toEqual([]);
	});
});
