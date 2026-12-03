import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { e2eDatabasePath, e2eSlot } from "../e2e-env";
export async function serverError(
	kind: "public404" | "fallback",
	language: string,
) {
	const dir = await mkdtemp(join(tmpdir(), "alfyai-error-result-"));
	try {
		const file = join(dir, "response.html");
		await promisify(execFile)(
			process.execPath,
			["tests/e2e/visual-battery/server-error.mjs", kind, language, file],
			{
				env: {
					...process.env,
					DATABASE_PATH: e2eDatabasePath(e2eSlot()),
					ORIGIN: "http://127.0.0.1",
				},
			},
		);
		return await readFile(file, "utf8");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}
