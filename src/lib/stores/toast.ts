import { writable } from "svelte/store";

export type ToastType = "success" | "error";

export interface ToastEntry {
	id: string;
	type: ToastType;
	message: string;
	/** An optional inline action beside the message (redesign §9.3: "Toast.svelte for undo toasts") — e.g. "Undo". Requires `onAction` too, or it is not rendered. */
	actionLabel?: string;
	/** Dismisses the toast, then runs the action (Toast.svelte's own click handler) — a caller never has to call `dismissToast` itself. */
	onAction?: () => void;
	/** Called when the toast closes or is displaced, excluding its own action. */
	onDismiss?: () => void;
}

const DEFAULT_TOAST_DURATION_MS = 4000;
const MAX_TOASTS = 3;

/** Ordered queue of active toasts. The Toast.svelte mount point renders this. */
export const toasts = writable<ToastEntry[]>([]);

let idCounter = 0;
const dismissTimers = new Map<string, ReturnType<typeof setTimeout>>();

function clearTimer(id: string) {
	const timer = dismissTimers.get(id);
	if (timer !== undefined) {
		clearTimeout(timer);
		dismissTimers.delete(id);
	}
}

/**
 * Push a toast onto the shared queue. Auto-dismisses after `duration` ms
 * (default 4s); pass `duration: 0` to keep it visible until the user (or
 * another `dismissToast`/`clearToasts` call) removes it.
 *
 * Returns the entry's id so a caller can dismiss it early if needed.
 */
export function showToast({
	type,
	message,
	duration = DEFAULT_TOAST_DURATION_MS,
	actionLabel,
	onAction,
	onDismiss,
}: {
	type: ToastType;
	message: string;
	duration?: number;
	actionLabel?: string;
	onAction?: () => void;
	onDismiss?: () => void;
}): string {
	const id = `toast-${++idCounter}`;
	if (duration > 0) {
		dismissTimers.set(
			id,
			setTimeout(() => dismissToast(id), duration),
		);
	}

	let evicted: ToastEntry | undefined;
	toasts.update((entries) => {
		const next = [
			...entries,
			{ id, type, message, actionLabel, onAction, onDismiss },
		];
		if (next.length > MAX_TOASTS) evicted = next.shift();
		if (evicted) clearTimer(evicted.id);
		return next;
	});
	evicted?.onDismiss?.();

	return id;
}

/** Manually dismiss a single toast (the Toast component's close button). */
export function dismissToast(
	id: string,
	reason: "dismiss" | "action" = "dismiss",
): void {
	let dismissed: ToastEntry | undefined;
	clearTimer(id);
	toasts.update((entries) =>
		entries.filter((entry) => {
			if (entry.id !== id) return true;
			dismissed = entry;
			return false;
		}),
	);
	if (reason === "dismiss") dismissed?.onDismiss?.();
}

/** Clear every active toast and cancel any pending auto-dismiss timers. */
export function clearToasts(): void {
	for (const id of [...dismissTimers.keys()]) clearTimer(id);
	toasts.set([]);
}
