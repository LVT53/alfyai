// The Memory worker's lanes, for scripts/deploy.sh and the Admin page: who was
// seen, on which release, and what is paused. Ids, times and booleans only.

import { json } from "@sveltejs/kit";
import { hasServiceKey } from "$lib/server/auth/hooks";
import { readWorkerStatus } from "$lib/server/services/memory-profile/worker-lanes";
import type { RequestHandler } from "./$types";

// The deploy script has no session: it comes with the service key, as at the
// drain route.
export const GET: RequestHandler = async ({ request, locals }) => {
	if (!hasServiceKey(request)) {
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
