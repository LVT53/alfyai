import { json } from "@sveltejs/kit";
import { requireApiUser } from "$lib/server/api/auth";
import { deleteComment, updateComment } from "$lib/server/services/artifacts";
import type { RequestHandler } from "./$types";

function noteTarget(event: Parameters<RequestHandler>[0]) {
	const user = requireApiUser(event);
	return {
		userId: user.id,
		artifactId: event.params.id,
		commentId: event.params.commentId,
		conversationId: event.url.searchParams.get("conversationId"),
	};
}

function updated(ok: boolean) {
	return ok
		? json({ ok: true })
		: json({ ok: false, reason: "not_found" }, { status: 404 });
}

export const PATCH: RequestHandler = async (event) => {
	const target = noteTarget(event);
	const payload = (await event.request.json().catch(() => null)) as {
		body?: unknown;
	} | null;
	if (typeof payload?.body !== "string" || !payload.body.trim()) {
		return json({ ok: false, reason: "invalid_request" }, { status: 400 });
	}
	return updated(await updateComment({ ...target, body: payload.body }));
};

export const DELETE: RequestHandler = async (event) =>
	updated(
		await deleteComment({ ...noteTarget(event), documentNoteOnly: true }),
	);
