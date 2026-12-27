import { json } from "@sveltejs/kit";
import type { MemoryHealthAction } from "$lib/memory-health-types";
import { requireAdmin } from "$lib/server/auth/hooks";
import { runMemoryHealthAction } from "$lib/server/services/memory-profile/admin-health-actions";
import { errorClass } from "$lib/server/services/memory-profile/delivery-errors";
import { MEMORY_HEALTH_HEADERS as headers } from "../../_shared";
import type { RequestHandler } from "./$types";

const ACTIONS = ["retry", "repair", "clear", "pause", "resume"] as const;

function requestedAction(body: unknown): MemoryHealthAction | null {
	if (!body || typeof body !== "object" || Array.isArray(body)) return null;
	const { action, ...rest } = body as { action?: unknown };
	return Object.keys(rest).length
		? null
		: (ACTIONS.find((known) => known === action) ?? null);
}

/** Retry, Repair, Clear, Pause or Resume; answers with the account as it is now. */
export const POST: RequestHandler = async (event) => {
	requireAdmin(event);
	const adminId = event.locals.user.id;
	const { userId } = event.params;

	let body: unknown;
	try {
		body = await event.request.json();
	} catch {
		return json({ error: "Invalid JSON" }, { status: 400, headers });
	}
	const action = requestedAction(body);
	if (!action)
		return json(
			{ error: `action must be one of ${ACTIONS.join(", ")}` },
			{ status: 400, headers },
		);

	try {
		const result = await runMemoryHealthAction({ userId, action, by: adminId });
		if (!result)
			return json({ error: "User not found." }, { status: 404, headers });
		// Who did what to whose Memory, as the two-step reset records it.
		console.info("[MEMORY] Administration action", {
			adminId,
			userId,
			action,
			affected: result.affected,
		});
		return json(result, { headers });
	} catch (error) {
		console.error("[MEMORY] Administration action failed", {
			action,
			error: errorClass(error),
		});
		return json(
			{ error: "Failed to change this account's Memory." },
			{ status: 500, headers },
		);
	}
};
