import { inspect } from "node:util";
import { APICallError, JSONParseError, NoObjectGeneratedError } from "ai";
import { vi } from "vitest";

/** Stands for a person's words in the tests of what a log line may hold. */
export const MARKED_TEXT = "marked private words 7f3a of a synthetic chat";

/** What the SDK throws when a provider refuses a request and repeats its input. */
export function refusalRepeatingInput(statusCode = 422): APICallError {
	const responseBody = JSON.stringify({ error: { message: MARKED_TEXT } });
	return new APICallError({
		message: `Invalid input: ${MARKED_TEXT}`,
		url: "http://127.0.0.1:9/v1/chat/completions",
		requestBodyValues: { messages: [{ role: "user", content: MARKED_TEXT }] },
		statusCode,
		responseBody,
		data: JSON.parse(responseBody),
	});
}

/** What the SDK throws when the model's reply is not the JSON it was asked for. */
export function unreadableReply(): NoObjectGeneratedError {
	return new NoObjectGeneratedError({
		message: "No object generated: could not parse the response.",
		cause: new JSONParseError({
			text: MARKED_TEXT,
			cause: new SyntaxError(`Unexpected token 'm', "${MARKED_TEXT}"`),
		}),
		text: MARKED_TEXT,
		response: { id: "r", timestamp: new Date(0), modelId: "m" },
		usage: {
			inputTokens: 1,
			outputTokens: 1,
			totalTokens: 2,
			inputTokenDetails: {
				noCacheTokens: undefined,
				cacheReadTokens: undefined,
				cacheWriteTokens: undefined,
			},
			outputTokenDetails: { textTokens: undefined, reasoningTokens: undefined },
		},
		finishReason: "stop",
	});
}

/**
 * Holds back the console and gives everything logged since as one string, each
 * object to its full depth: what the console itself prints of one is less.
 */
export function captureServerLog(): {
	text: () => string;
	restore: () => void;
} {
	const lines: string[] = [];
	const spies = (["info", "warn", "error"] as const).map((level) =>
		vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
			lines.push(
				args
					.map((arg) =>
						typeof arg === "string" ? arg : inspect(arg, { depth: null }),
					)
					.join(" "),
			);
		}),
	);
	return {
		text: () => lines.join("\n"),
		restore: () => {
			for (const spy of spies) spy.mockRestore();
		},
	};
}
