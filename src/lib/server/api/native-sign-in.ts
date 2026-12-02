import { signInLocation } from "$lib/shared/sign-in-navigation";

export function nativeSignInRedirect(
	location: string,
	retryAfter?: string | null,
): Response {
	const headers = new Headers({
		Location: location,
		"Cache-Control": "no-store",
	});
	if (retryAfter) headers.set("Retry-After", retryAfter);
	return new Response(null, { status: 303, headers });
}

/** Native HTML forms reuse the JSON endpoints' decisions and present them on the login page. */
export async function nativeSignInFailure(
	response: Response,
	next: string | null,
	origin: string,
	step?: "two-step" | "backup",
): Promise<Response> {
	const body = (await response.json()) as {
		errorKey?: string;
		details?: { triesLeft?: number };
	};
	const key = body.errorKey ?? "login.unexpectedError";
	const params: Record<string, string> = { notice: key };
	if (
		step &&
		![
			"login.twoStepTooManyTries",
			"login.twoStepExpired",
			"login.twoStepRestart",
		].includes(key)
	)
		params.step = step;
	const retryAfter = response.headers.get("Retry-After");
	if (retryAfter)
		params.retryAt = String(Date.now() + Number(retryAfter) * 1000);
	if (body.details?.triesLeft !== undefined)
		params.tries = String(body.details.triesLeft);
	return nativeSignInRedirect(signInLocation(next, origin, params), retryAfter);
}
