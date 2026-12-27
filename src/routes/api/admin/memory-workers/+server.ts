// The Memory worker's lanes, for scripts/deploy.sh and the Admin page: who was
// seen, on which release, and what is paused. Ids, times and booleans only.

import { timingSafeEqual } from "node:crypto";
import { json } from "@sveltejs/kit";
import { getBearerToken } from "$lib/server/auth/hooks";
import { config } from "$lib/server/env";
import { readWorkerStatus } from "$lib/server/services/memory-profile/worker-lanes";
import type { RequestHandler } from "./$types";

// As the drain route: a bearer token equal to ALFYAI_API_SIGNING_KEY is the
// service path of the deploy script, which has no session.
function hasServiceAuth(request: Request): boolean {
	const signingKey = config.alfyaiApiSigningKey.trim();
	if (!signingKey) return false;

	const token = getBearerToken(request.headers.get("authorization"));
	if (!token) return false;

	const expected = Buffer.from(signingKey);
	const provided = Buffer.from(token);
	if (expected.length !== provided.length) return false;
	return timingSafeEqual(expected, provided);
}

export const GET: RequestHandler = async ({ request, locals }) => {
	if (!hasServiceAuth(request)) {
		if (!locals.user) {
			return json({ error: "Unauthorized" }, { status: 401 });
		}
		if (locals.user.role !== "admin") {
			return json({ error: "Forbidden" }, { status: 403 });
		}
	}
	return json(readWorkerStatus(), {
		headers: { "Cache-Control": "private, no-store" },
	});
};
