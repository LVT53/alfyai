export function chatErrorKind({
	error,
	waitingOffline,
	hasPartial,
}: {
	error?: Error & { code?: unknown };
	waitingOffline?: boolean;
	hasPartial?: boolean;
}): "timeout" | "offline" | "interrupted" | "other" {
	if (waitingOffline) return "offline";
	if (hasPartial) return "interrupted";
	if (error?.code === "timeout" || error?.name === "TimeoutError")
		return "timeout";
	return "other";
}
