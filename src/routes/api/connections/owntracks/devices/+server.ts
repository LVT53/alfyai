import { json } from "@sveltejs/kit";
import { requireApiUser } from "$lib/server/api/auth";
import { createJsonErrorResponse } from "$lib/server/api/responses";
import {
	OwnTracksError,
	owntracksListDevices,
} from "$lib/server/services/connections/providers/owntracks";
import type { RequestHandler } from "./$types";

// GET lists only devices from the caller’s assigned OwnTracks user.
export const GET: RequestHandler = async (event) => {
	const user = requireApiUser(event);

	try {
		return json(await owntracksListDevices(user.id));
	} catch (err) {
		const status =
			err instanceof OwnTracksError && err.code === "not_configured"
				? 409
				: 502;
		return createJsonErrorResponse(
			err instanceof OwnTracksError
				? err.message
				: "Failed to list OwnTracks devices",
			status,
		);
	}
};
