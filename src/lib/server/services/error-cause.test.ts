import { inspect } from "node:util";
import {
	APICallError,
	InvalidPromptError,
	LoadAPIKeyError,
	RetryError,
} from "ai";
import { describe, expect, it } from "vitest";
import {
	classifyErrorCause,
	errorForLog,
	isAbortErrorCause,
	isRetryableErrorCause,
	readErrorHttpStatus,
	unwrapBrokenReplyError,
} from "./error-cause";
import {
	MARKED_TEXT,
	refusalRepeatingInput,
	unreadableReply,
} from "./error-cause.test-helpers";

describe("classifyErrorCause", () => {
	it("classifies a structured AbortError by name, not message text", () => {
		const abort = Object.assign(new Error("cancelled"), {
			name: "AbortError",
		});
		expect(classifyErrorCause(abort)).toBe("abort");
	});

	it("does NOT classify a bare message mentioning 'abort' as an abort cause", () => {
		// E1 — the old failover.ts landmine: message.includes("abort") matched
		// any prose containing the word, including a completely unrelated
		// network failure. A real AbortController-fired abort always sets
		// `.name === "AbortError"`; text alone is not a reliable signal.
		const notAnAbort = new Error("connection reset (client abort)");
		expect(classifyErrorCause(notAnAbort)).not.toBe("abort");
		expect(classifyErrorCause(notAnAbort)).toBe("network");
	});

	it("does NOT classify a bare message mentioning 'prompt' as invalid_request", () => {
		const notInvalidPrompt = new Error("connection reset while sending prompt");
		expect(classifyErrorCause(notInvalidPrompt)).not.toBe("invalid_request");
		expect(classifyErrorCause(notInvalidPrompt)).toBe("network");
	});

	it("classifies a real InvalidPromptError instance as invalid_request", () => {
		const error = new InvalidPromptError({
			prompt: [],
			message: "Invalid prompt: too many messages",
		});
		expect(classifyErrorCause(error)).toBe("invalid_request");
	});

	it("classifies a real LoadAPIKeyError instance as auth", () => {
		const error = new LoadAPIKeyError({ message: "Missing API key" });
		expect(classifyErrorCause(error)).toBe("auth");
	});

	it("classifies HTTP status codes structurally, ahead of message text", () => {
		expect(
			classifyErrorCause(Object.assign(new Error("nope"), { statusCode: 401 })),
		).toBe("auth");
		expect(
			classifyErrorCause(Object.assign(new Error("nope"), { statusCode: 403 })),
		).toBe("auth");
		expect(
			classifyErrorCause(Object.assign(new Error("nope"), { statusCode: 429 })),
		).toBe("rate_limit");
		expect(
			classifyErrorCause(Object.assign(new Error("nope"), { statusCode: 503 })),
		).toBe("provider_unavailable");
		expect(
			classifyErrorCause(Object.assign(new Error("nope"), { statusCode: 400 })),
		).toBe("invalid_request");
	});

	it("walks the cause chain for a structured HTTP status", () => {
		const wrapped = new Error("wrapped", {
			cause: Object.assign(new Error("inner"), { statusCode: 503 }),
		});
		expect(classifyErrorCause(wrapped)).toBe("provider_unavailable");
	});

	it("falls back to narrow technical-term text matching with no structured signal", () => {
		expect(classifyErrorCause(new Error("request timed out"))).toBe("timeout");
		expect(classifyErrorCause(new Error("fetch failed"))).toBe("network");
		expect(classifyErrorCause(new Error("too many requests"))).toBe(
			"rate_limit",
		);
		expect(classifyErrorCause(new Error("service unavailable"))).toBe(
			"provider_unavailable",
		);
		expect(classifyErrorCause(new Error("stream ended unexpectedly"))).toBe(
			"premature_completion",
		);
	});

	it("classifies unrecognized errors as unknown", () => {
		expect(classifyErrorCause(new Error("something odd happened"))).toBe(
			"unknown",
		);
		expect(classifyErrorCause(null)).toBe("unknown");
		expect(classifyErrorCause("a bare string")).toBe("unknown");
	});
});

describe("isAbortErrorCause", () => {
	it("is true only for a structured AbortError name", () => {
		expect(
			isAbortErrorCause(Object.assign(new Error("x"), { name: "AbortError" })),
		).toBe(true);
		expect(isAbortErrorCause(new Error("operation abort"))).toBe(false);
		expect(isAbortErrorCause(null)).toBe(false);
	});

	it("walks the cause chain", () => {
		const wrapped = new Error("wrapped", {
			cause: Object.assign(new Error("inner"), { name: "AbortError" }),
		});
		expect(isAbortErrorCause(wrapped)).toBe(true);
	});
});

describe("readErrorHttpStatus", () => {
	it("reads statusCode or status, preferring statusCode", () => {
		expect(
			readErrorHttpStatus(Object.assign(new Error("x"), { statusCode: 418 })),
		).toBe(418);
		expect(
			readErrorHttpStatus(Object.assign(new Error("x"), { status: 502 })),
		).toBe(502);
		expect(readErrorHttpStatus(new Error("no status"))).toBeNull();
	});
});

describe("isRetryableErrorCause", () => {
	it("treats transient causes as retryable", () => {
		for (const cause of [
			"timeout",
			"rate_limit",
			"network",
			"provider_unavailable",
			"premature_completion",
		] as const) {
			expect(isRetryableErrorCause(cause)).toBe(true);
		}
	});

	it("treats terminal/unknown causes as non-retryable", () => {
		for (const cause of [
			"abort",
			"auth",
			"invalid_request",
			"provider_error",
			"unknown",
		] as const) {
			expect(isRetryableErrorCause(cause)).toBe(false);
		}
	});
});

describe("unwrapBrokenReplyError", () => {
	// What AI SDK 7 throws when the connection breaks while a reply is being
	// read: the reply's own 200 and the real failure as the cause.
	const reply = (statusCode: number, cause?: unknown) =>
		new APICallError({
			message: "Failed to process successful response",
			url: "https://provider.invalid/v1/chat/completions",
			requestBodyValues: {},
			statusCode,
			cause,
		});

	it("classifies a broken reply by its cause, not by its 200", () => {
		const cause = Object.assign(new Error("read ECONNRESET"), {
			code: "ECONNRESET",
		});
		const broken = reply(200, cause);
		expect(unwrapBrokenReplyError(broken)).toBe(cause);
		expect(classifyErrorCause(broken)).toBe("network");
		expect(isRetryableErrorCause(classifyErrorCause(broken))).toBe(true);
	});

	it("leaves a reply that could not be parsed, a refusal and a bare 200 as they are", () => {
		const unreadable = reply(
			200,
			new InvalidPromptError({ prompt: [], message: "synthetic" }),
		);
		const refused = reply(503, new Error("synthetic"));
		const bare = reply(200);
		for (const error of [unreadable, refused, bare])
			expect(unwrapBrokenReplyError(error)).toBe(error);
	});
});

describe("errorForLog", () => {
	it("keeps the name and status of a refused model call and none of its text", () => {
		expect(errorForLog(refusalRepeatingInput(422))).toEqual({
			name: "AI_APICallError",
			status: 422,
			cause: "invalid_request",
			at: expect.any(Array),
		});
		expect(errorForLog(unreadableReply())).toEqual({
			name: "AI_NoObjectGeneratedError",
			cause: "provider_error",
			at: expect.any(Array),
		});
	});

	it("reads the status of the last try when the SDK gave up retrying", () => {
		const last = refusalRepeatingInput(503);
		expect(
			errorForLog(
				new RetryError({
					message: `Failed after 3 attempts. Last error: ${last.message}`,
					reason: "maxRetriesExceeded",
					errors: [last, last, last],
				}),
			),
		).toEqual({
			name: "AI_RetryError",
			status: 503,
			cause: "provider_error",
			at: expect.any(Array),
		});
	});

	it("keeps the machine code of a connection that failed, wherever the chain has it", () => {
		const error = new TypeError("fetch failed", {
			cause: Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:9"), {
				code: "ECONNREFUSED",
			}),
		});
		expect(errorForLog(error)).toEqual({
			name: "TypeError",
			code: "ECONNREFUSED",
			cause: "network",
			at: expect.any(Array),
		});
	});

	it("names an error class that never set a name of its own", () => {
		class ReportFailure extends Error {}
		expect(errorForLog(new ReportFailure(MARKED_TEXT))).toEqual({
			name: "ReportFailure",
			cause: "unknown",
			at: expect.any(Array),
		});
	});

	it("lets no text through a name, a code, a cause or a thrown value", () => {
		const cyclic = Object.assign(new Error(MARKED_TEXT), {
			name: MARKED_TEXT,
			code: MARKED_TEXT,
			status: MARKED_TEXT,
		});
		cyclic.cause = cyclic;
		for (const thrown of [
			cyclic,
			new Error(MARKED_TEXT, { cause: MARKED_TEXT }),
			MARKED_TEXT,
			{ message: MARKED_TEXT },
			null,
			undefined,
		]) {
			expect(inspect(errorForLog(thrown), { depth: null })).not.toContain(
				"marked",
			);
		}
		expect(errorForLog(MARKED_TEXT)).toEqual({
			name: "string",
			cause: "unknown",
		});
	});

	it("tells an app's own timeout, a dropped connection and a bug from one another", () => {
		const causes = [
			new Error("Timed out waiting for first upstream output"),
			new Error("socket hang up"),
			new Error("Provider model is disabled"),
		].map((error) => errorForLog(error).cause);
		expect(causes).toEqual(["timeout", "network", "unknown"]);
	});

	it("tells a reply whose connection dropped from a whole reply that could not be read", () => {
		const reply = (cause: Error) =>
			errorForLog(
				new APICallError({
					message: "synthetic",
					url: "http://127.0.0.1:9",
					requestBodyValues: {},
					statusCode: 200,
					cause,
				}),
			).cause;
		expect(reply(new Error("socket hang up"))).not.toBe(
			reply(new SyntaxError("Unexpected token")),
		);
	});

	it("says where a bug happened: up to five frames of function and place", () => {
		const fail = (depth: number): never => {
			if (depth === 0) throw new TypeError(MARKED_TEXT);
			return fail(depth - 1);
		};
		let thrown: unknown;
		try {
			fail(8);
		} catch (error) {
			thrown = error;
		}
		const { at } = errorForLog(thrown);
		expect(at).toHaveLength(5);
		for (const frame of at ?? [])
			expect(frame).toMatch(/^fail .*error-cause\.test\.ts:\d+:\d+$/);
	});

	it("takes no frame out of a message that looks like one", () => {
		const forged = `    at ${MARKED_TEXT.replaceAll(" ", "_")} (/marked/path.ts:1:2)`;
		const error = new Error(`first line\n${forged}\n    at /marked/other:3:4`);
		const { at } = errorForLog(error);
		expect(at?.length).toBeGreaterThan(0);
		expect(at?.join("\n")).not.toContain("marked");
	});

	it("takes only whole frame lines, and only their function and place", () => {
		const error = new Error("synthetic");
		error.stack = [
			"Error: synthetic",
			"    at run (file:///app/build/server.js:10:5)",
			"    at async Object.send [as post] (/app/src/send.ts:2:3)",
			"    at /app/src/plain.ts:4:5",
			`    at ${MARKED_TEXT} (/app/src/named.ts:6:7)`,
			"    at run (https://example.com/marked?q=marked:1:2)",
			`    at run (/app/src/a.ts:1:2) ${MARKED_TEXT}`,
			`    ${MARKED_TEXT}`,
		].join("\n");
		expect(errorForLog(error).at).toEqual([
			"run file:///app/build/server.js:10:5",
			"Object.send /app/src/send.ts:2:3",
			"/app/src/plain.ts:4:5",
		]);
	});

	it("gives no frames when the stack does not start with the error's own head", () => {
		const error = new Error("synthetic");
		// V8 writes the stack when it is first read, so read it before the change.
		expect(error.stack).toContain("synthetic");
		error.message = "changed after it was thrown";
		expect(errorForLog(error)).not.toHaveProperty("at");
	});

	it("never throws on an error with odd fields", () => {
		const error = new Error("synthetic");
		Object.assign(error, { message: 5, stack: 7 });
		expect(errorForLog(error)).toEqual({ name: "Error", cause: "unknown" });
	});
});
