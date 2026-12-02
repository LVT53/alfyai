import { writable } from "svelte/store";
import { isSessionExpiredResponse } from "$lib/session-expiry";

/**
 * Whether this tab's login session is still good, as the server last answered.
 *
 * `expired` drives the persistent row at the top of the app shell. `alertCount`
 * is a monotonic counter the signed-out band uses for a brief visual pulse
 * when another action is refused. It survives `clearSessionExpiry()`.
 */
type SessionExpiryState = {
	expired: boolean;
	alertCount: number;
};

/**
 * One pulse per window, even if several concurrent requests are refused.
 * A later attempt can draw attention back to the band.
 */
const ALERT_THROTTLE_MS = 30_000;

export const sessionExpiry = writable<SessionExpiryState>({
	expired: false,
	alertCount: 0,
});

// Mirrored outside the store so non-reactive callers can ask without a
// subscription, the same way the other stores in this folder expose their
// current value to plain functions.
let expired = false;
let lastAlertAt = 0;
// A response only speaks for the auth state in which its request began.
// Transitions retire in-flight evidence; this is ordering, not wall-clock trust.
let sessionGeneration = 0;

export function captureSessionRequest(): number {
	return sessionGeneration;
}

export function isSessionExpired(): boolean {
	return expired;
}

/**
 * Record that the server has refused a request because the session is gone.
 * Idempotent for the row; throttled for the pulse.
 */
export function markSessionExpired(generation = sessionGeneration): void {
	if (generation !== sessionGeneration) return;
	if (!expired) sessionGeneration += 1;
	const now = Date.now();
	const announce = now - lastAlertAt >= ALERT_THROTTLE_MS;
	if (announce) lastAlertAt = now;
	expired = true;
	sessionExpiry.update((state) =>
		state.expired && !announce
			? state
			: {
					expired: true,
					alertCount: state.alertCount + (announce ? 1 : 0),
				},
	);
}

/**
 * Forget the expiry: a request has just succeeded, so this tab has a working
 * session again (signing in on the login screen, or in another tab). The
 * attention counter deliberately survives so the next refusal advances it.
 */
export function clearSessionExpiry(generation = sessionGeneration): void {
	if (generation !== sessionGeneration) return;
	// Explicit reauthentication/reset also retires requests when already healthy.
	sessionGeneration += 1;
	if (!expired) return;
	expired = false;
	lastAlertAt = 0;
	sessionExpiry.update((state) => ({
		expired: false,
		alertCount: state.alertCount,
	}));
}

/**
 * The single place a browser transport hands a response to this store. Reads
 * two fields off the response and nothing else — the store stays out of the
 * business of making requests, per the boundary in this folder's AGENTS.md.
 */
export function observeSessionFromResponse(
	response:
		| {
				ok?: boolean;
				status: number;
				headers?: { get(name: string): string | null } | null;
		  }
		| null
		| undefined,
	generation = sessionGeneration,
): void {
	if (!response) return;
	if (isSessionExpiredResponse(response)) {
		markSessionExpired(generation);
		return;
	}
	const ok =
		typeof response.ok === "boolean"
			? response.ok
			: response.status >= 200 && response.status < 300;
	// A healthy observation without a transition must not retire sibling calls.
	if (ok && expired) clearSessionExpiry(generation);
}
