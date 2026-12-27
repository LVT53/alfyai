import { json } from "@sveltejs/kit";
import { requireAdmin } from "$lib/server/auth/hooks";
import { readHindsightStatus } from "$lib/server/services/memory-profile/hindsight-status";
import { MEMORY_HEALTH_HEADERS as headers } from "../_shared";
import type { RequestHandler } from "./$types";

/**
 * Whether Hindsight answers and is the right one. Kept for half a minute;
 * `?refresh=1` is the page's Re-check, which asks again every few seconds at
 * most.
 */
export const GET: RequestHandler = async (event) => {
	requireAdmin(event);
	const refresh = event.url.searchParams.get("refresh") === "1";
	return json(await readHindsightStatus({ refresh }), { headers });
};
