// @always-run: exercises file or process inputs outside Vitest’s import graph.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Regression guard for Task 7 / C2 ("Visible toggle off-state in settings").
//
// The hand-rolled toggles (`<label><input type="checkbox" class="peer
// sr-only">...<div class="peer ... peer-checked:bg-accent">`) painted their
// off-state track with `bg-surface-secondary`, an UNDEFINED Tailwind token
// (the `surface` color group only defines `page` / `elevated` / `overlay` /
// `code`) — so the class compiled to nothing and the off track was fully
// transparent.
//
// The shared kit switch paints both states from theme-aware tokens.
const settingsComponentsDir = dirname(fileURLToPath(import.meta.url));

function readComponent(fileName: string): string {
	return readFileSync(join(settingsComponentsDir, fileName), "utf-8");
}

const handRolledSites: Array<{ file: string; label: string }> = [
	{
		file: "ModelForm.svelte",
		label: "ModelForm.svelte (model enabled toggle)",
	},
];

const migratedSites: Array<{ file: string; label: string }> = [
	{
		file: "SettingsAdminSystemPane.svelte",
		label: "SettingsAdminSystemPane.svelte",
	},
	{ file: "ProviderList.svelte", label: "ProviderList.svelte" },
];

describe("Hand-rolled toggle off-state track uses a defined token", () => {
	for (const { file, label } of handRolledSites) {
		it(`${label}: no bg-surface-secondary remains`, () => {
			expect(readComponent(file)).not.toContain("bg-surface-secondary");
		});

		it(`${label}: track uses bg-border and keeps peer-checked:bg-accent`, () => {
			expect(readComponent(file)).toMatch(
				/bg-border[^"]*peer-checked:bg-accent/,
			);
		});
	}
});

describe("Migrated toggles use the shared switch", () => {
	for (const { file, label } of migratedSites) {
		it(`${label}: no undefined surface token, and no hand-rolled peer track`, () => {
			const source = readComponent(file);
			expect(source).not.toContain("bg-surface-secondary");
			expect(source).not.toContain("peer-checked:bg-accent");
		});
	}

	it("paints the off track and eases the thumb through the kit", () => {
		const css = readFileSync(
			new URL("../../../../lib/styles/kit/30-fields.css", import.meta.url),
			"utf-8",
		);
		const tokens = readFileSync(
			new URL("../../../../app.css", import.meta.url),
			"utf-8",
		);
		expect(tokens).toMatch(
			/--switch-track-off: color-mix\(\s*in srgb,\s*var\(--text-primary\) 16%,\s*transparent\s*\)/,
		);
		expect(css).toMatch(
			/\.switch::before \{[^}]*background-color: var\(--switch-track-off\)/,
		);
		expect(css).toMatch(
			/\.switch:is\(\[aria-checked="true"\], \[data-on\]\)::before \{[^}]*background-color: var\(--accent-fill\)/,
		);
		expect(css).toMatch(
			/\.switch::after \{[^}]*transition: translate var\(--duration-standard\)/,
		);
	});
});
