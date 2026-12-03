// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Owner, 2026-12-03: "on hover of any item row, the image/illustration is pushed up
// against its box, there's missing padding there". The hover wash is the row button's own
// box (the kit's `.list-main`), and the row's `padding: 0` took its inline inset away.
// On a phone the Pictures List/Grid switch also ran the full width of the screen.
const style = readFileSync(
	join(dirname(fileURLToPath(import.meta.url)), "DocumentsList.svelte"),
	"utf8",
).split("<style>")[1];
const escaped = (text: string): string =>
	text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const rule = (selector: string): string =>
	new RegExp(`${escaped(selector)}\\s*\\{([^}]*)\\}`).exec(style)?.[1] ?? "";

describe("DocumentsList rows and switch", () => {
	it("keeps the kit's inline inset around a row's icon, so the hover wash does not touch it", () => {
		const open = rule(".document-open");
		expect(open).toMatch(/padding-block:\s*0/);
		// A bare `padding: 0` would remove the inset on every side.
		expect(open).not.toMatch(/padding:\s*0/);
		expect(open).not.toMatch(/padding-inline/);
	});

	it("drops the inset only in a table cell, which already pads its row", () => {
		expect(rule("td > .document-open")).toMatch(/padding-inline:\s*0/);
	});

	it("makes the Pictures List/Grid switch as wide as its two buttons, at the end of its row", () => {
		const toggle = rule(".documents-view-toggle");
		expect(toggle).toMatch(/width:\s*fit-content/);
		expect(toggle).toMatch(/margin-inline-start:\s*auto/);
		expect(
			rule(".documents-view-toggle :global(.pictures-seg-option)"),
		).toMatch(/justify-content:\s*center/);
	});
});
