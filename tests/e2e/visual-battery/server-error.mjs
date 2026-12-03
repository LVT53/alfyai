// Exercise the built SvelteKit server in a separate process. Only this process's
// manifest changes. All rendering, hooks, translations and error HTML are real.

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [kind, language, output] = process.argv.slice(2);
const built = (name) =>
	pathToFileURL(join(process.cwd(), "build/server", name)).href;
const { Server } = await import(built("index.js"));
const { manifest } = await import(built("manifest.js"));
const internals = { ...manifest._ };
const missing = kind === "public404";
let faults = 0;
if (missing)
	internals.routes = internals.routes.filter(
		(route) => route.id !== "/about" && !route.id.includes("[...rest"),
	);
else {
	internals.nodes = [...internals.nodes];
	internals.nodes[0] = async () => {
		faults++;
		throw new Error("Synthetic root layout failure");
	};
}
const server = new Server({ ...manifest, _: internals });
await server.init({ env: process.env });
const req = new Request(`http://127.0.0.1/${missing ? "about" : "login"}`, {
	headers: { accept: "text/html", cookie: `alfyai-ui-language=${language}` },
});
const response = await server.respond(req, {
	getClientAddress: () => "127.0.0.1",
});
const html = await response.text();
if (
	missing
		? response.status !== 404
		: response.status !== 500 || !faults || !html.includes('class="fb-screen"')
)
	throw Error(
		"Server did not render the requested error: " +
			response.status +
			" " +
			response.headers.get("location"),
	);
writeFileSync(output, html);
process.exit(0);
