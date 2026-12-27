import { json } from "@sveltejs/kit";
import { requireAdmin } from "$lib/server/auth/hooks";
import { readMemoryAccountHealth } from "$lib/server/services/memory-profile/admin-health";
import { errorClass } from "$lib/server/services/memory-profile/delivery-errors";
import { MEMORY_HEALTH_HEADERS as headers } from "../_shared";
import type { RequestHandler } from "./$types";

/** One account's Memory: its state and its problems, one by one. */
export const GET: RequestHandler = async (event) => {
	requireAdmin(event);
	try {
		const detail = readMemoryAccountHealth(event.params.userId);
		return detail
			? json(detail, { headers })
			: json({ error: "User not found." }, { status: 404, headers });
	} catch (error) {
		console.error("[MEMORY] Account health read failed", {
			error: errorClass(error),
		});
		return json(
			{ error: "Failed to load Memory health." },
			{ status: 500, headers },
		);
	}
};
