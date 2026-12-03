/**
 * The Document body's debounced save loop (Feature 2 · Artifacts, Slice 1,
 * T7), mirroring the injectable-delay shape `createDraftPersistence` already
 * uses for the composer's own draft save
 * (`src/lib/client/conversation-session.ts:426-429`): a factory, not a hook,
 * so `DocumentBody.svelte` can own one instance per mount and a test can
 * drive it with fake timers and a stub `save`.
 *
 * Pure — no DOM, no `@tiptap/*` — so it never counts against T7.8's
 * lazy-chunk boundary even though `DocumentBody.svelte` imports it eagerly.
 *
 * Failure handling lives here, once, per `slice-1.md §Failure modes`:
 *   - a transient failure (a thrown error — offline, a dropped connection)
 *     keeps retrying: the next `schedule(...)` call still queues a save.
 *   - `too_large` and `not_found` are NOT transient (`slice-1.md` T7.10/T7.11):
 *     `stop()` is called for the caller, and every further `schedule(...)` is
 *     a no-op until `resume()` — a 2 MiB document or a deleted artifact must
 *     never be retried on every keystroke.
 */

import {
	parseDocument,
	serializeDocument,
} from "$lib/shared/artifact-document/blocks";
import type { SaveSummaryKind } from "$lib/shared/artifacts/version-summaries";

/**
 * Overlay local block changes on a newer server version. Blocks the reader
 * left alone come from the server, including any parts Alfy inserted.
 */
export function rebaseDocumentTyping(
	base: string,
	local: string,
	remote: string,
) {
	const baseline = parseDocument(base, { mint: false }).blocks;
	const typed = parseDocument(local, { mint: false }).blocks;
	const incoming = parseDocument(remote, { mint: false }).blocks;
	const before = new Map(baseline.map((block) => [block.id, block]));
	const edited = new Map(typed.map((block) => [block.id, block]));
	const after = new Map(incoming.map((block) => [block.id, block]));
	const conflicts: string[] = [];
	for (const block of baseline) {
		const mine = edited.get(block.id);
		const theirs = after.get(block.id);
		if (
			mine?.hash !== block.hash &&
			theirs?.hash !== block.hash &&
			mine?.hash !== theirs?.hash
		) {
			conflicts.push(block.id);
		}
	}
	const merged = incoming.flatMap((block) => {
		const original = before.get(block.id);
		const mine = edited.get(block.id);
		return original && mine?.hash !== original.hash
			? mine
				? [mine]
				: []
			: [block];
	});
	let insertAt = 0;
	for (const block of typed) {
		const existing = merged.findIndex((entry) => entry.id === block.id);
		if (existing >= 0) insertAt = existing + 1;
		else if (
			!before.has(block.id) ||
			before.get(block.id)?.hash !== block.hash
		) {
			merged.splice(insertAt, 0, block);
			insertAt += 1;
		}
	}
	return { markdown: serializeDocument(merged), conflicts };
}

export interface DocumentAutosaveResult {
	ok: boolean;
	reason?: string;
	version?: number;
	/** RV-1B, coordinator item 6: the saved body's new hash, for the caller to remember as its next `baseHash`. */
	bodyHash?: string;
}

/**
 * What a save says about itself besides "the user typed". `summaryKind` names
 * one of the fixed version summaries (Undo or Redo of Alfy's change); it stays
 * with the queued save for the whole debounce window — typing right after an
 * Undo is still part of that save — and applies to that one save only.
 */
export interface DocumentAutosaveSaveOptions {
	summaryKind?: SaveSummaryKind;
	/**
	 * An Undo or Redo of Alfy's change names the Alfy version it acts on (ruling
	 * 76, A5): without it the server can only write an ordinary edit, and History
	 * cannot fold the Undo onto the change it undid.
	 */
	summaryVersion?: number;
	/**
	 * Set by the autosave when several Undos or Redos are queued into one save
	 * ("Undo all"): the first of the Alfy versions they act on, `summaryVersion`
	 * being the newest. The save names the range, so History marks every one of
	 * them (RV-V I-3).
	 */
	summaryFromVersion?: number;
}

export interface DocumentAutosaveHandle {
	/** Queues `markdown` to save after the debounce delay. A no-op once stopped. */
	schedule: (markdown: string, options?: DocumentAutosaveSaveOptions) => void;
	/** Cancels any pending timer and saves immediately, if anything is queued. */
	flush: (options?: {
		keepalive?: boolean;
	}) => Promise<DocumentAutosaveResult | null>;
	/** Stops accepting new schedules (a non-transient refusal: too_large, not_found). */
	stop: () => void;
	/** Re-arms the loop after `stop()` — used once the deleted-document escape hatch lands on a new artifact. */
	resume: () => void;
	/** True once `stop()` has been called and `resume()` has not undone it. */
	readonly stopped: boolean;
}

export function createDocumentAutosave(options: {
	save: (
		markdown: string,
		saveOptions?: DocumentAutosaveSaveOptions,
		keepalive?: boolean,
	) => Promise<DocumentAutosaveResult>;
	onResult?: (result: DocumentAutosaveResult, markdown: string) => void;
	delayMs?: number;
}): DocumentAutosaveHandle {
	const delayMs = options.delayMs ?? 800;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let pending: string | null = null;
	let pendingSummaryKind: SaveSummaryKind | undefined;
	let pendingSummaryVersion: number | undefined;
	let pendingSummaryFromVersion: number | undefined;
	let stopped = false;
	let generation = 0;
	let inFlight: Promise<DocumentAutosaveResult> | null = null;

	function clearTimer(): void {
		if (timer) {
			clearTimeout(timer);
			timer = null;
		}
	}

	async function runSave(
		markdown: string,
		saveOptions?: DocumentAutosaveSaveOptions,
		keepalive = false,
	): Promise<DocumentAutosaveResult> {
		// Called with the markdown alone when there is nothing more to say, so a
		// plain autosave reaches `save` exactly as it always has.
		const saveGeneration = generation;
		const run = (
			keepalive
				? options.save(markdown, saveOptions, true)
				: saveOptions
					? options.save(markdown, saveOptions)
					: options.save(markdown)
		).then(
			(result) => {
				if (saveGeneration === generation) options.onResult?.(result, markdown);
				return result;
			},
			(error: unknown) => {
				// A thrown error (network down, DNS failure, …) is the offline
				// case: transient, so the loop is left running for the next
				// scheduled save to retry.
				const result: DocumentAutosaveResult = {
					ok: false,
					reason: "offline",
				};
				if (saveGeneration === generation) options.onResult?.(result, markdown);
				void error;
				return result;
			},
		);
		inFlight = run;
		const result = await run;
		if (inFlight === run) inFlight = null;
		return result;
	}

	/** Hands the queued save over — its markdown and the kind it carries — and empties the queue. */
	function takePending(): {
		markdown: string;
		saveOptions?: DocumentAutosaveSaveOptions;
	} | null {
		const markdown = pending;
		const summaryKind = pendingSummaryKind;
		const summaryVersion = pendingSummaryVersion;
		const summaryFromVersion = pendingSummaryFromVersion;
		pending = null;
		pendingSummaryKind = undefined;
		pendingSummaryVersion = undefined;
		pendingSummaryFromVersion = undefined;
		if (markdown === null) return null;
		return summaryKind
			? {
					markdown,
					saveOptions: {
						summaryKind,
						...(summaryVersion !== undefined ? { summaryVersion } : {}),
						...(summaryVersion !== undefined &&
						summaryFromVersion !== undefined &&
						summaryFromVersion < summaryVersion
							? { summaryFromVersion }
							: {}),
					},
				}
			: { markdown };
	}

	return {
		schedule(markdown: string, scheduleOptions?: DocumentAutosaveSaveOptions) {
			if (stopped) return;
			pending = markdown;
			// Sticky until this queue is saved: a later plain schedule inside the
			// same window must not turn an Undo's save back into an ordinary one.
			if (scheduleOptions?.summaryKind) {
				const named = scheduleOptions.summaryVersion;
				if (
					scheduleOptions.summaryKind === pendingSummaryKind &&
					named !== undefined &&
					pendingSummaryVersion !== undefined
				) {
					// Several Undos (or Redos) in one window ("Undo all"): one save, naming
					// the range of Alfy versions they act on, in whatever order they came.
					pendingSummaryFromVersion = Math.min(
						pendingSummaryFromVersion ?? pendingSummaryVersion,
						named,
					);
					pendingSummaryVersion = Math.max(pendingSummaryVersion, named);
				} else {
					pendingSummaryKind = scheduleOptions.summaryKind;
					pendingSummaryVersion = named;
					pendingSummaryFromVersion = undefined;
				}
			}
			clearTimer();
			timer = setTimeout(() => {
				timer = null;
				const next = takePending();
				if (next) void runSave(next.markdown, next.saveOptions);
			}, delayMs);
		},
		async flush({ keepalive } = {}) {
			clearTimer();
			if (keepalive && inFlight && pending !== null) {
				const saveGeneration = generation;
				await inFlight;
				if (saveGeneration !== generation) return null;
				clearTimer();
			}
			const next = takePending();
			if (next) return runSave(next.markdown, next.saveOptions, keepalive);
			return inFlight;
		},
		stop() {
			stopped = true;
			generation += 1;
			clearTimer();
			pending = null;
			pendingSummaryKind = undefined;
			pendingSummaryVersion = undefined;
			pendingSummaryFromVersion = undefined;
		},
		resume() {
			stopped = false;
		},
		get stopped() {
			return stopped;
		},
	};
}
