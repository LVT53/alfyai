/** Return a path that remains on this origin when used as a redirect. */
export function signInDestination(
	next: string | null,
	origin: string,
	backupLeft?: number,
): string {
	let url = new URL("/", origin);
	if (next) {
		try {
			const candidate = new URL(next, origin);
			if (
				candidate.origin === origin &&
				candidate.pathname.startsWith("/") &&
				!candidate.pathname.startsWith("//") &&
				candidate.pathname !== "/login" &&
				candidate.pathname !== "/logout"
			)
				url = candidate;
		} catch {
			// Invalid addresses fall back to Home.
		}
	}
	if (backupLeft !== undefined)
		url.searchParams.set("twoStepBackupLeft", String(backupLeft));
	return url.pathname + url.search + url.hash;
}

export function signInLocation(
	next: string | null,
	origin: string,
	params: Record<string, string> = {},
): string {
	const query = new URLSearchParams(params);
	if (next) query.set("next", signInDestination(next, origin));
	return query.size ? `/login?${query}` : "/login";
}
