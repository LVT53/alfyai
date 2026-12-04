// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Owner, 2026-12-03, on a phone: the Chat Artifacts "List to Grid switcher is full width",
// and "the top bar is way too full ... cut off file names". These read the panel's own
// CSS, the way ItemGrid.test.ts and ArtifactPanelHeader.test.ts read theirs: the browser
// is where they are drawn, and the kit's phone rules are only there.
const here = dirname(fileURLToPath(import.meta.url));
const styleOf = (file: string): string =>
	readFileSync(join(here, file), "utf8").split("<style>")[1];
const escaped = (text: string): string =>
	text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const rule = (css: string, selector: string): string =>
	new RegExp(`${escaped(selector)}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

describe("DocumentWorkspace on a phone", () => {
	const style = styleOf("DocumentWorkspace.svelte");

	it("makes the List/Grid switch as wide as its two buttons, at the end of its row", () => {
		const tools = rule(style, ".artifact-panel-list-tools");
		expect(tools).toMatch(/width:\s*fit-content/);
		expect(tools).toMatch(/margin:\s*0 0 var\(--space-sm\) auto/);
		// ...with each icon in the middle of its half, not against the left padding.
		expect(
			rule(style, ".artifact-panel-list-tools :global(.pictures-seg-option)"),
		).toMatch(/justify-content:\s*center/);
	});

	it("draws the Notes control as its icon alone: no word beside it, the count on the icon's corner", () => {
		// Owner (3.0): "it would be enough if it was only the icon at the top,
		// without the 'Notes' text next to it." The icon stays, with its count,
		// its accessible name and its pressed state; the visible word does not.
		const markup = readFileSync(
			join(here, "DocumentWorkspace.svelte"),
			"utf8",
		).split("<style>")[0];
		expect(markup).not.toContain("workspace-note-label");
		expect(markup).not.toMatch(/\$t\(["']artifacts\.note\.title["']\)/);
		expect(markup).toMatch(/aria-label=\{\$t\(["']artifacts\.note\.count["']/);
		expect(markup).toMatch(/aria-pressed=\{documentCommentsShown\}/);
		expect(markup).toContain("workspace-comments-count");
		expect(rule(style, ".workspace-comments-count")).toMatch(
			/position:\s*absolute/,
		);
	});

	it("leaves the button the kit's own icon-button size, with no word-shaped override", () => {
		const source = readFileSync(join(here, "DocumentWorkspace.svelte"), "utf8");
		// The width/gap/static-badge rules existed only to make room for the word.
		expect(source).not.toContain("workspace-note-button");
		expect(source).not.toContain("workspace-note-label");
	});

	it("lets the name of an item with no kind wrap, and its crowded actions wrap, below 768px", () => {
		const phone =
			/@media \(max-width: 767px\) \{\s*\.workspace-shell-mobile \.workspace-title-static\s*\{([^}]*)\}\s*\.workspace-shell-mobile \.workspace-header-actions\s*\{([^}]*)\}/.exec(
				style,
			);
		expect(phone).not.toBeNull();
		expect(phone?.[1]).toMatch(/white-space:\s*normal/);
		expect(phone?.[1]).toMatch(/overflow-wrap:\s*anywhere/);
		expect(phone?.[2]).toMatch(/flex-wrap:\s*wrap/);
		expect(phone?.[2]).toMatch(/flex-shrink:\s*1/);
	});
});

describe("DocumentPreviewToolbar's page box", () => {
	const source = readFileSync(
		join(here, "DocumentPreviewToolbar.svelte"),
		"utf8",
	);

	it("uses the kit's compact input and a box wide enough for a two-digit page", () => {
		// The kit's regular input pads 12px a side: in 2rem, page 12 showed as "1".
		expect(source).toMatch(/class="input input-sm preview-toolbar-page-input"/);
		const floating = rule(
			source.split("<style>")[1],
			".preview-toolbar-floating .preview-toolbar-page-input",
		);
		expect(floating).toMatch(/width:\s*2\.5rem/);
	});
});
