import { json } from "@sveltejs/kit";
import { requireApiUser } from "$lib/server/api/auth";
import { createJsonErrorResponse } from "$lib/server/api/responses";
import {
	hasLocalDistillEnabled,
	setLocalDistillEnabled,
} from "$lib/server/services/connections/locality";
import type { RequestHandler } from "./$types";

// GET /api/connections/locality — returns the effective private-processing choice.
export const GET: RequestHandler = async (event) => {
	const user = requireApiUser(event);

	const localDistill = await hasLocalDistillEnabled(user.id);

	return json({ localDistill });
};

// PATCH /api/connections/locality — saves the caller's private-processing choice.
export const PATCH: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	const userId = user.id;

	let body: { localDistill?: unknown };
	try {
		body = await event.request.json();
	} catch {
		return createJsonErrorResponse("Invalid JSON", 400);
	}

	if (typeof body.localDistill !== "boolean") {
		return createJsonErrorResponse("localDistill must be a boolean", 400);
	}

	await setLocalDistillEnabled(userId, body.localDistill);

	return json({ localDistill: body.localDistill });
};
