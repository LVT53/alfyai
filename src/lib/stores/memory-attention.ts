import { derived, readonly, writable } from "svelte/store";
import { fetchMemoryHealthSummary } from "$lib/client/api/admin-memory-health";
import {
	type MemoryDismissals,
	type MemoryTrouble,
	readMemoryDismissals,
	storeMemoryDismissals,
} from "$lib/client/degraded-capabilities";
import type { MemoryHealthOverall } from "$lib/memory-health-types";

type Overall = Pick<
	MemoryHealthOverall,
	"needsAttention" | "waiting" | "worker" | "deletedAccounts"
>;

/** How long an answer is good for: the admin band's own pace. */
const FRESH_MS = 5 * 60_000;

const troubles = writable<MemoryTrouble[]>([]);
/** Up to which count each kind was dismissed; read from the session once. */
const dismissed = writable<MemoryDismissals | null>(null);
let readAt: number | null = null;
let reading: Promise<void> | null = null;

/**
 * What an administrator should know about people's Memory, what stops everybody
 * first: the mark and the number on Administration's Memory item. Empty until it
 * is known; only administrators' surfaces ask.
 */
export const memoryTroubles = readonly(troubles);

/** The one of them the band on Home and in chat tells: the first not dismissed. */
export const memoryBand = derived([troubles, dismissed], ([$all, $dismissed]) =>
	$all.find(({ kind, count }) => count > ($dismissed?.[kind] ?? 0)),
);

/**
 * Learning that is off matters only once something waits for it, so a fresh
 * install is left alone; a restart passes by itself.
 */
function troublesOf(overall: Overall): MemoryTrouble[] {
	const { worker, waiting, needsAttention, deletedAccounts } = overall;
	const stopped = waiting > 0 && (worker.restoreHold || !worker.on);
	const all: MemoryTrouble[] = [
		{ kind: "hold", count: Number(stopped && worker.restoreHold) },
		{ kind: "off", count: Number(stopped && !worker.restoreHold) },
		{ kind: "accounts", count: needsAttention },
		{ kind: "deletions", count: deletedAccounts.failed + deletedAccounts.late },
	];
	return all.filter(({ count }) => count > 0);
}

/**
 * The Memory page's own reads feed this too, so what is put right there leaves
 * the band at once. What was dismissed falls with the real count, so trouble
 * that went away and returned is told again.
 */
export function noteMemoryHealth(overall: Overall): void {
	const next = troublesOf(overall);
	dismissed.update((before) => {
		const known = before ?? readMemoryDismissals();
		const kept: MemoryDismissals = {};
		for (const { kind, count } of next)
			if (known[kind]) kept[kind] = Math.min(known[kind], count);
		storeMemoryDismissals(kept);
		return kept;
	});
	troubles.set(next);
	readAt = Date.now();
}

/** Hides this message until there is more of the same trouble. */
export function dismissMemoryTrouble({ kind, count }: MemoryTrouble): void {
	dismissed.update((before) => {
		const next = { ...before, [kind]: count };
		storeMemoryDismissals(next);
		return next;
	});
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
