// @always-run: every source of this folder, for the codes it throws

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { NativeMemoryError } from "./contracts";
import {
	errorClass,
	MEMORY_DELIVERY_ERROR_CODES,
	memoryDeliveryErrorCode,
	memoryDeliveryFailure,
} from "./delivery-errors";

const folder = dirname(fileURLToPath(import.meta.url));
const CODE = /^(?:(?:memory|native)_[a-z0-9_]+|stale_memory)$/;

interface Throw {
	where: string;
	/** `Error`, whose retry rule the list holds, or `NativeMemoryError`. */
	type: "Error" | "NativeMemoryError";
	codes: string[];
	/** The source of the first argument, for an argument that names no code. */
	argument: string;
}

/**
 * Every `Error(…)` and `NativeMemoryError(…)` the given sources make, with the
 * codes its first argument can be: literals, both sides of a condition or a
 * `??`, and the constants of the folder it names. A request's refusal
 * (`MemoryRequestError`) is an HTTP answer, never a delivery's failure.
 */
function throwsIn(sources: Array<{ name: string; text: string }>): Throw[] {
	const files = sources.map(({ name, text }) =>
		ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true),
	);
	const constants = new Map<string, ts.Expression>();
	const visit = (node: ts.Node, see: (node: ts.Node) => void) => {
		see(node);
		ts.forEachChild(node, (child) => visit(child, see));
	};
	for (const file of files)
		for (const statement of file.statements)
			if (ts.isVariableStatement(statement))
				for (const { name, initializer } of statement.declarationList
					.declarations)
					if (ts.isIdentifier(name) && initializer)
						constants.set(name.text, initializer);
	const codesOf = (expression: ts.Node, seen = new Set<string>()): string[] => {
		const codes: string[] = [];
		visit(expression, (node) => {
			if (ts.isStringLiteralLike(node)) codes.push(node.text);
			else if (ts.isTemplateExpression(node))
				codes.push(
					...["retain", "consolidation"].map(
						(kind) =>
							node.head.text +
							node.templateSpans
								.map((span) => kind + span.literal.text)
								.join(""),
					),
				);
			else if (ts.isIdentifier(node) && !seen.has(node.text)) {
				const value = constants.get(node.text);
				if (value) codes.push(...codesOf(value, new Set([...seen, node.text])));
			}
		});
		return codes.filter((code) => CODE.test(code));
	};
	const found: Throw[] = [];
	for (const file of files)
		visit(file, (node) => {
			if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return;
			const type = node.expression.getText(file);
			if (type !== "Error" && type !== "NativeMemoryError") return;
			const [argument] = node.arguments ?? [];
			if (!argument) return;
			const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
			found.push({
				where: `${file.fileName}:${line + 1}`,
				type,
				codes: codesOf(argument),
				argument: argument.getText(file),
			});
		});
	return found;
}

const sources = readdirSync(folder)
	.filter(
		(name) =>
			name.endsWith(".ts") &&
			// The list itself.
			name !== "delivery-errors.ts" &&
			!/\.(?:test|test-support|test-helpers|eval-fixtures)\.ts$/.test(name),
	)
	.map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") }));

describe("the closed list of Memory delivery codes", () => {
	it("holds every code this folder throws", () => {
		const thrown = throwsIn(sources);
		// The scan sees the folder: a scan that finds nothing proves nothing.
		expect(thrown.length).toBeGreaterThan(200);
		const known = new Set(MEMORY_DELIVERY_ERROR_CODES);
		const missing = thrown.flatMap(({ where, type, codes }) =>
			codes
				.filter((code) =>
					// A plain error's code needs its retry rule too, which only the
					// plain half of the list holds.
					type === "Error"
						? memoryDeliveryErrorCode(new Error(code)) !== code
						: !known.has(code),
				)
				.map((code) => `${where} ${type} ${code}`),
		);
		expect(missing).toEqual([]);
	});

	it("knows every native error whose code the scan cannot read", () => {
		// Each passes on a code another error already carried.
		const unread = throwsIn(sources)
			.filter(
				({ type, codes }) => type === "NativeMemoryError" && !codes.length,
			)
			.map(({ where, argument }) => `${where.split(":")[0]} ${argument}`);
		expect(unread).toEqual([
			"curation-runner.ts code",
			"curation-runner.ts error.code",
		]);
	});

	it("would see a new code however it is written", () => {
		const text = `
			const LATER = "memory_new_constant";
			const ENDS = { a: "native_new_end" };
			function f(x: boolean) {
				if (x) throw Error("memory_new_plain");
				if (x) throw new Error(x ? "memory_new_left" : "memory_new_right");
				if (x) throw new NativeMemoryError(LATER, false);
				throw new NativeMemoryError(ENDS[key], false);
			}`;
		expect(
			throwsIn([{ name: "new.ts", text }]).flatMap(({ codes }) => codes),
		).toEqual([
			"memory_new_plain",
			"memory_new_left",
			"memory_new_right",
			"memory_new_constant",
			"native_new_end",
		]);
	});

	it("lists each code once, in order, and nothing but codes", () => {
		expect([...MEMORY_DELIVERY_ERROR_CODES]).toEqual(
			[...new Set(MEMORY_DELIVERY_ERROR_CODES)].sort(),
		);
		expect(
			MEMORY_DELIVERY_ERROR_CODES.filter((code) => !CODE.test(code)),
		).toEqual([]);
	});
});

describe("memoryDeliveryFailure", () => {
	it.each([
		["memory_publication_stale", true],
		["memory_consolidation_incomplete", true],
		// Memory off, an account being erased, an old epoch: none can succeed.
		["memory_fence_stale", false],
		["memory_source_revoked", false],
		["memory_source_changed", false],
		["memory_source_scope_changed", false],
		["memory_historical_permission_changed", false],
		["memory_candidate_unaccepted", false],
		["memory_edit_rejected", false],
		["memory_migration_authored_observation_changed", false],
	])("keeps a plain %s as its code, retryable: %s", (code, retryable) => {
		expect(memoryDeliveryFailure(new Error(code))).toMatchObject({
			code,
			retryable,
		});
	});

	it("passes a native error on as it is", () => {
		const error = new NativeMemoryError("native_retain_waiting", true, {
			waitStartedAt: 7,
		});
		expect(memoryDeliveryFailure(error)).toBe(error);
	});

	it.each([
		["an unknown code", new Error("memory_never_listed")],
		["a sentence", new Error("My kayak is green")],
		["a code inside a sentence", new Error("memory_fence_stale: My kayak")],
		["an object's own key", new Error("constructor")],
		["a type error", new TypeError("kayak is not iterable")],
		["a thrown string", "memory_fence_stale"],
		["nothing", undefined],
	])("keeps nothing of %s", (_, error) => {
		const failure = memoryDeliveryFailure(error);
		expect(failure).toMatchObject({
			code: "memory_preparation_failed",
			message: "memory_preparation_failed",
			retryable: false,
		});
		expect(failure.cause).toBeUndefined();
	});

	it("never stores a native error's code the list does not hold", () => {
		// A saved rejection can hold a message instead of a code.
		expect(
			memoryDeliveryFailure(new NativeMemoryError("My kayak is green", true)),
		).toMatchObject({ code: "memory_preparation_failed", retryable: true });
	});

	it("names an error's class for the log, never its message", () => {
		expect(errorClass(new TypeError("My kayak"))).toBe("TypeError");
		expect(errorClass("My kayak")).toBe("string");
	});
});
