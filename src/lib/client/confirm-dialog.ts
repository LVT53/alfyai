import { writable } from "svelte/store";

interface ConfirmOptions {
	title: string;
	message: string;
	confirmText: string;
	danger?: boolean;
}

interface ConfirmRequest extends ConfirmOptions {
	resolve: (confirmed: boolean) => void;
}

const active = writable<ConfirmRequest | null>(null);
export const confirmation = { subscribe: active.subscribe };

let current: ConfirmRequest | null = null;

/** A visible question owns the dialog until the person answers or leaves. */
export function confirmAction(options: ConfirmOptions): Promise<boolean> {
	if (current) return Promise.resolve(false);
	return new Promise((resolve) => {
		current = { ...options, resolve };
		active.set(current);
	});
}

export function settleConfirmation(
	confirmed: boolean,
	request = current,
): void {
	if (!request || request !== current) return;
	current = null;
	active.set(null);
	request.resolve(confirmed);
}
