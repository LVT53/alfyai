import { readonly, writable } from "svelte/store";
import { fetchMemoryHealthSummary } from "$lib/client/api/admin-memory-health";
import type { MemoryHealthOverall } from "$lib/memory-health-types";

/** How long an answer is good for: the admin band's own pace. */
const FRESH_MS = 5 * 60_000;

const count = writable<number | null>(null);
let readAt: number | null = null;
let reading: Promise<void> | null = null;

/**
 * How many accounts' Memory needs an administrator: the number on
 * Administration's Memory item and what the band on Home and in chat goes by.
 * Null until it is known; only administrators' surfaces ask.
 */
export const memoryAttention = readonly(count);

/** The Memory page's own reads feed this too, so what is put right there leaves the band at once. */
export function noteMemoryHealth(
	overall: Pick<MemoryHealthOverall, "needsAttention">,
): void {
	readAt = Date.now();
	count.set(overall.needsAttention);
}

/**
 * Asks the server for the numbers alone, at most once in five minutes however
 * often a page mounts; `force` is for a caller with a timer of its own. A failed
 * read keeps what is known.
 */
export function checkMemoryAttention(
	options: { force?: boolean } = {},
): Promise<void> {
	if (!options.force && readAt !== null && Date.now() - readAt < FRESH_MS)
		return Promise.resolve();
	reading ??= fetchMemoryHealthSummary()
		.then(({ overall }) => noteMemoryHealth(overall))
		.catch(() => {})
		.finally(() => {
			reading = null;
		});
	return reading;
}
