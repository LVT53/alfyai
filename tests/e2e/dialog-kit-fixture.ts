import { resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";

// Bundle the actual kit components for a browser composition test. The app
// has no menu inside a DialogShell yet. This fixture ships with no app route
// and uses the stylesheet served by the regular app build.
export async function buildDialogKitFixture(): Promise<string> {
	const result = await build({
		configFile: false,
		plugins: [svelte({ configFile: false })],
		resolve: { alias: { $lib: resolve("src/lib") } },
		build: {
			write: false,
			emptyOutDir: false,
			minify: false,
			lib: {
				entry: resolve("tests/fixtures/ui/dialog-kit-mount.ts"),
				formats: ["es"],
			},
		},
		logLevel: "error",
	});
	const bundle = (Array.isArray(result) ? result : [result])
		.flatMap((part) => ("output" in part ? part.output : []))
		.find((part) => part.type === "chunk");
	if (!bundle) throw new Error("Missing dialog kit browser fixture");
	return bundle.code;
}
