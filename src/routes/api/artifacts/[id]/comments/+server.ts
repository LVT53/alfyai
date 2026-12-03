import { json } from "@sveltejs/kit";
import { requireApiUser } from "$lib/server/api/auth";
import { createComment, getArtifact } from "$lib/server/services/artifacts";
import type { Anchor } from "$lib/shared/artifacts/anchor";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async (event) => {
	const user = requireApiUser(event);
	const artifactId = event.params.id;
	const conversationId = event.url.searchParams.get("conversationId");

	const payload = (await event.request.json().catch(() => null)) as {
		anchor?: unknown;
		body?: unknown;
		parentId?: unknown;
	} | null;
	if (!payload || typeof payload.body !== "string" || !payload.body.trim()) {
		return json({ ok: false, reason: "invalid_request" }, { status: 400 });
	}

	const artifact = await getArtifact({
		userId: user.id,
		artifactId,
		conversationId,
	});
	if (!artifact) {
		return json({ ok: false, reason: "not_found" }, { status: 404 });
	}

	if (payload.parentId != null) {
		return json({ ok: false, reason: "invalid_request" }, { status: 400 });
	}

	if (artifact.kind !== "document" && artifact.kind !== "canvas") {
		return json({ ok: false, reason: "invalid_request" }, { status: 400 });
	}

	const comment = await createComment({
		userId: user.id,
		artifactId,
		conversationId,
		// createComment (`toAnchor`) validates the real shape; this route only
		// forwards whatever the client sent, never trusting this assertion.
		anchor: (payload.anchor ?? null) as Anchor | null,
		author: "user",
		body: payload.body.trim(),
	});
	if (!comment) {
		return json({ ok: false, reason: "invalid_request" }, { status: 400 });
	}

	return json({ ok: true, comment });
};
