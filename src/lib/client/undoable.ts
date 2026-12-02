import { get } from "svelte/store";
import { t } from "$lib/i18n";
import { dismissToast, showToast } from "$lib/stores/toast";

export function runUndoable({
	message,
	delayMs = 8000,
	commit,
	onUndo,
	onError,
}: {
	message: string;
	delayMs?: number;
	commit: (options: { keepalive: boolean }) => void | Promise<void>;
	onUndo: () => void;
	onError?: (error: unknown) => void;
}): () => void {
	let pending = true;

	function finish(): boolean {
		if (!pending) return false;
		pending = false;
		clearTimeout(timer);
		window.removeEventListener("pagehide", onPageHide);
		dismissToast(toastId);
		return true;
	}

	async function commitOnce(keepalive: boolean) {
		if (!finish()) return;
		try {
			// Start the request in this event, before the document goes away.
			await commit({ keepalive });
		} catch (error) {
			onError?.(error);
		}
	}

	const onPageHide = () => void commitOnce(true);
	const timer = setTimeout(() => void commitOnce(false), delayMs);
	const toastId = showToast({
		type: "success",
		message,
		duration: 0,
		onDismiss: () => void commitOnce(false),
		actionLabel: get(t)("common.undo"),
		onAction: () => {
			if (finish()) onUndo();
		},
	});
	window.addEventListener("pagehide", onPageHide);
	return () => void commitOnce(false);
}
