import { json } from "@sveltejs/kit";
import { requireAuth } from "$lib/server/auth/hooks";
import {
	listGeneratedFileHistory,
	restoreGeneratedFileVersion,
} from "$lib/server/services/knowledge/store/generated-file-history";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = (event) => {
	requireAuth(event);
	const versions = listGeneratedFileHistory(
		event.locals.user.id,
		event.params.id,
	);
	if (versions.length === 0)
		return json({ error: "File not found" }, { status: 404 });
	return json({ versions });
};

export const POST: RequestHandler = async (event) => {
	requireAuth(event);
	const body: { versionId?: unknown; expectedCurrentId?: unknown } | null =
		await event.request.json().catch(() => null);
	if (
		typeof body?.versionId !== "string" ||
		typeof body.expectedCurrentId !== "string"
	) {
		return json({ error: "Invalid file version" }, { status: 400 });
	}
	const result = restoreGeneratedFileVersion({
		userId: event.locals.user.id,
		artifactId: event.params.id,
		versionId: body.versionId,
		expectedCurrentId: body.expectedCurrentId,
	});
	if (result.status === "unavailable") {
		return json({ error: "File version not found" }, { status: 404 });
	}
	if (result.status === "conflict") {
		return json({ error: "The current version changed" }, { status: 409 });
	}
	return json({ versions: result.versions });
};
