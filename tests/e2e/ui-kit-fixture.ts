import { resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";

// Bundle the actual kit components without shipping a test route in the app.
export async function buildUiKitFixture(
	fixture: "dialog" | "toast",
): Promise<string> {
	const result = await build({
		configFile: false,
		plugins: [svelte({ configFile: false })],
		resolve: { alias: { $lib: resolve("src/lib") } },
		build: {
			write: false,
			emptyOutDir: false,
			minify: false,
			lib: {
				entry: resolve(`tests/fixtures/ui/${fixture}-kit-mount.ts`),
				formats: ["es"],
			},
		},
		logLevel: "error",
	});
	const bundle = (Array.isArray(result) ? result : [result])
		.flatMap((part) => ("output" in part ? part.output : []))
		.find((part) => part.type === "chunk");
	if (!bundle) throw new Error(`Missing ${fixture} kit browser fixture`);
	return bundle.code;
}
