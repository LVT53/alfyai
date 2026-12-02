import { resolve } from "node:path";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";

// Bundle the actual kit components without shipping a test route in the app.
export async function buildUiKitFixture(
	fixture: "dialog" | "toast" | "section-index",
): Promise<string> {
	const result = await build({
		configFile: false,
		plugins: [
			svelte({ configFile: false }),
			{
				name: "ui-kit-fixture-navigation",
				resolveId(id) {
					if (id === "$app/navigation" || id === "$app/state") return `\0${id}`;
				},
				load(id) {
					if (id === "\0$app/state")
						return "export const page = { state: {} };";
					if (id === "\0$app/navigation") {
						return `export const pushState = (url, state) => history.pushState(state, "", url);
							export const replaceState = (url, state) => history.replaceState(state, "", url);`;
					}
				},
			},
		],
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
	const output = (Array.isArray(result) ? result : [result]).flatMap((part) =>
		"output" in part ? part.output : [],
	);
	const bundle = output.find((part) => part.type === "chunk");
	if (!bundle) throw new Error(`Missing ${fixture} kit browser fixture`);
	const css = output
		.filter((part) => part.type === "asset" && part.fileName.endsWith(".css"))
		.map((part) => String(part.source))
		.join("\n");
	if (!css) return bundle.code;
	// Vite emits scoped Svelte styles separately from the library entry.
	return `const fixtureStyle = document.createElement("style");
fixtureStyle.textContent = ${JSON.stringify(css)};
document.head.append(fixtureStyle);
${bundle.code}`;
}
