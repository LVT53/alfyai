import { readdirSync } from "node:fs";
import { join } from "node:path";

// Use the live application dictionaries so a newly added untranslated label is checked.
export const strings: {
	en: Record<string, string>;
	hu: Record<string, string>;
} = { en: {}, hu: {} };
const exact = new Set<string>();
const patterns = new Map<string, string>();
const dir = join(process.cwd(), "src/lib/i18n");
for (const file of readdirSync(dir)) {
	if (!file.endsWith(".ts") || file.endsWith(".test.ts") || file === "index.ts")
		continue;
	const dict = (await import(join(dir, file))).default;
	if (!dict?.en || !dict.hu) throw Error(`Invalid locale dictionary: ${file}`);
	Object.assign(strings.en, dict.en);
	Object.assign(strings.hu, dict.hu);
	for (const [key, value] of Object.entries(dict.en)) {
		if (typeof value !== "string" || typeof dict.hu[key] !== "string") continue;
		const en = value.replace(/\s+/g, " ").trim();
		if (
			en === dict.hu[key].replace(/\s+/g, " ").trim() ||
			en.length < 3 ||
			!/[A-Za-z]{2}/.test(en)
		)
			continue;
		if (/\{[^}]+\}/.test(en)) {
			const [literal] = en
				.split(/\{[^}]+\}/)
				.map((s) => s.trim())
				.sort((a, b) => b.length - a.length);
			if (literal.length >= 5) patterns.set(en, literal);
		} else exact.add(en);
	}
}
export const languagePairs = {
	exact: [...exact],
	patterns: [...patterns].map(([source, literal]) => ({ source, literal })),
};
