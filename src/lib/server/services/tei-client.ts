import { getConfig } from "$lib/server/config-store";

function trimTrailingSlash(value: string): string {
	return value.endsWith("/") ? value.slice(0, -1) : value;
}

const ERROR_ANSWER_MAX_CHARS = 200;

/**
 * A TEI server refused a request. What it answered can repeat the text it was
 * sent, so the message is the status alone and the answer is a private field:
 * code may ask for it, and logging the error does not print it.
 */
export class TeiRequestError extends Error {
	override readonly name = "TeiRequestError";
	readonly statusCode: number;
	readonly #answer: string;

	constructor(statusCode: number, statusText: string, answer: string) {
		super(`TEI request failed: ${statusCode} ${statusText}`.trim());
		this.statusCode = statusCode;
		this.#answer = answer;
	}

	/** The start of what the server answered, "" for any other error. Never log it. */
	static answerOf(error: unknown): string {
		return error instanceof TeiRequestError ? error.#answer : "";
	}
}

export async function postToTei<T>(params: {
	baseUrl: string;
	path: string;
	apiKey?: string;
	body: Record<string, unknown>;
	/** A caller that cannot wait as long as TEI_TIMEOUT_MS gives its own, shorter deadline. */
	timeoutMs?: number;
}): Promise<T> {
	const { teiTimeoutMs } = getConfig();
	const controller = new AbortController();
	const timeoutId = setTimeout(
		() => controller.abort(),
		Math.min(teiTimeoutMs, params.timeoutMs ?? teiTimeoutMs),
	);

	try {
		const headers: Record<string, string> = {
			"Content-Type": "application/json",
		};

		if (params.apiKey) {
			headers.Authorization = `Bearer ${params.apiKey}`;
		}

		const response = await fetch(
			`${trimTrailingSlash(params.baseUrl)}${params.path}`,
			{
				method: "POST",
				headers,
				body: JSON.stringify(params.body),
				signal: controller.signal,
			},
		);

		if (!response.ok) {
			const bodyText = await response.text().catch(() => "");
			throw new TeiRequestError(
				response.status,
				response.statusText,
				bodyText.trim().slice(0, ERROR_ANSWER_MAX_CHARS),
			);
		}

		return (await response.json()) as T;
	} finally {
		clearTimeout(timeoutId);
	}
}
