// @always-run: reads every source file under src and scripts.
// The AI SDK names v7 deprecates and v8 removes, that give no warning at run
// time: only the source shows that one came back. The names that do warn are
// caught by ai-sdk-deprecation-warnings.test.ts.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/** The old name, and where this app used it before the rename. */
const DEPRECATED: Array<[RegExp, string]> = [
	[/\bstepCountIs\b/, "isStepCount: normal-chat-model, a script"],
	[/\bonStepFinish\b/, "onStepEnd: normal-chat-model"],
	[/\bOnStepFinishEvent\b/, "GenerateTextStepEndEvent: normal-chat-model"],
	[/\.fullStream\b|\["fullStream"\]/, "stream: normal-chat-model"],
	[/\bexperimental_repairToolCall\b/, "repairToolCall: normal-chat-model"],
	[
		/\bresult\.(response|reasoningText)\b/,
		"result.finalStep.*: normal-chat-model, normal-chat-control-model",
	],
	[
		/import \{[^}]*\bsimulateReadableStream\b[^}]*\} from "ai\/test"/,
		'import from "ai": sentry-config.ai.test',
	],
];

const sources = ["src", "scripts"].flatMap((root) =>
	readdirSync(root, { recursive: true, encoding: "utf8" })
		.filter((file) => /\.(ts|mjs|js|svelte)$/.test(file))
		.map((file) => join(root, file)),
);
// Only files that use the SDK: `result.response` is an ordinary name elsewhere.
const users = sources
	.map((file) => ({ file, text: readFileSync(file, "utf8") }))
	.filter(({ text }) => /from "(ai|ai\/test|@ai-sdk\/[^"]+)"/.test(text));

/**
 * `system` is our own name too, so it is deprecated only in what the SDK is
 * handed: an object holding a `model` and its `messages` or `prompt`. Was in
 * title-generator, the control models, the ChatGPT import, the model run and
 * three scripts; the option is `instructions`.
 */
function requestsWithSystem(file: string, text: string): string[] {
	const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest);
	const found: string[] = [];
	const visit = (node: ts.Node) => {
		if (ts.isObjectLiteralExpression(node)) {
			const keys = node.properties.map((property) =>
				property.name && ts.isIdentifier(property.name)
					? property.name.text
					: "",
			);
			if (
				keys.includes("model") &&
				(keys.includes("messages") || keys.includes("prompt")) &&
				keys.includes("system")
			) {
				const at = source.getLineAndCharacterOfPosition(node.getStart(source));
				found.push(`${file}:${at.line + 1}`);
			}
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return found;
}

describe("deprecated AI SDK names", () => {
	it("finds the files that use the SDK", () => {
		expect(users.map(({ file }) => file)).toContain(
			join("src", "lib", "server", "services", "title-generator.ts"),
		);
	});

	it.each(DEPRECATED)("%s stays gone", (pattern) => {
		expect(
			users.filter(({ text }) => pattern.test(text)).map(({ file }) => file),
		).toEqual([]);
	});

	it("hands no request a `system` option", () => {
		expect(
			users.flatMap(({ file, text }) => requestsWithSystem(file, text)),
		).toEqual([]);
	});
});
