import { isHttpError, isRedirect, json } from "@sveltejs/kit";
import { requireAuth } from "$lib/server/auth/hooks";
import { deleteConversationWithCleanup } from "$lib/server/services/cleanup";
import {
	getConversationCards,
	getConversationDetail,
} from "$lib/server/services/conversation-detail/read-model";
import {
	getConversation,
	moveConversationToProject,
	setConversationMemoryIncognito,
	setConversationSidebarPinned,
	updateConversationTitle,
} from "$lib/server/services/conversations";
import { invalidateHomeSummary } from "$lib/server/services/home-summary";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async (event) => {
	requireAuth(event);
	const user = event.locals.user;
	if (!user) {
		return json({ error: "Unauthorized" }, { status: 401 });
	}

	try {
		const { id } = event.params;
		const requestedView = event.url.searchParams.get("view");
		// `cards` is the light view the chat page's picture-card poll reads: the
		// image cards alone, never the message window or the sidecar. Any other
		// value keeps the two views there were — `bootstrap` for a brand-new
		// conversation, `full` for everything else (an unrecognized value too).
		const payload =
			requestedView === "cards"
				? await getConversationCards({
						userId: user.id,
						conversationId: id,
					})
				: await getConversationDetail({
						userId: user.id,
						conversationId: id,
						view: requestedView === "bootstrap" ? "bootstrap" : "full",
					});
		if (!payload) {
			return json({ error: "Conversation not found" }, { status: 404 });
		}

		return json(payload);
	} catch (err) {
		if (isHttpError(err) || isRedirect(err)) {
			throw err;
		}
		console.error("Error loading conversation:", err);
		return json({ error: "Failed to load conversation" }, { status: 500 });
	}
};

export const PATCH: RequestHandler = async (event) => {
	requireAuth(event);
	const user = event.locals.user;
	if (!user) {
		return json({ error: "Unauthorized" }, { status: 401 });
	}
	const { id } = event.params;

	const body = await event.request.json().catch(() => null);
	if (!body) {
		return json({ error: "Body is required" }, { status: 400 });
	}

	if ("sidebarPinned" in body) {
		if (typeof body.sidebarPinned !== "boolean") {
			return json(
				{ error: "sidebarPinned must be a boolean" },
				{ status: 400 },
			);
		}
		const conversation = await setConversationSidebarPinned(
			user.id,
			id,
			body.sidebarPinned,
		);
		if (!conversation) {
			return json({ error: "Conversation not found" }, { status: 404 });
		}
		return json(conversation);
	}

	if ("memoryIncognito" in body) {
		if (typeof body.memoryIncognito !== "boolean") {
			return json(
				{ error: "memoryIncognito must be a boolean" },
				{ status: 400 },
			);
		}

		const conversation = await setConversationMemoryIncognito(
			user.id,
			id,
			body.memoryIncognito,
		);
		if (!conversation) {
			if (!(await getConversation(user.id, id))) {
				return json({ error: "Conversation not found" }, { status: 404 });
			}
			return json(
				{ error: "incognito_requires_empty_conversation" },
				{ status: 409 },
			);
		}

		return json(conversation);
	}

	// Handle project assignment
	if ("projectId" in body) {
		const projectId =
			body.projectId === null || typeof body.projectId === "string"
				? body.projectId
				: undefined;
		if (projectId === undefined) {
			return json(
				{ error: "projectId must be a string or null" },
				{ status: 400 },
			);
		}
		const conversation = await moveConversationToProject(
			user.id,
			id,
			projectId,
		);
		if (!conversation) {
			return json({ error: "Conversation not found" }, { status: 404 });
		}
		return json(conversation);
	}

	// Handle title rename
	if (typeof body.title !== "string" || body.title.trim().length === 0) {
		return json({ error: "Title is required" }, { status: 400 });
	}

	const conversation = await updateConversationTitle(
		user.id,
		id,
		body.title.trim(),
	);
	if (!conversation) {
		return json({ error: "Conversation not found" }, { status: 404 });
	}
	return json(conversation);
};

export const DELETE: RequestHandler = async (event) => {
	requireAuth(event);
	const user = event.locals.user;
	if (!user) {
		return json({ error: "Unauthorized" }, { status: 401 });
	}
	const { id } = event.params;

	let deleted: Awaited<ReturnType<typeof deleteConversationWithCleanup>>;
	try {
		deleted = await deleteConversationWithCleanup(user.id, id);
	} catch (error) {
		console.error(
			"[CONVERSATION_DELETE] Failed to fully delete conversation:",
			error,
		);
		return json(
			{ error: "Failed to fully delete conversation" },
			{ status: 500 },
		);
	}

	if (!deleted) {
		return json({ error: "Conversation not found" }, { status: 404 });
	}
	// Same 30-second summary as a rename: a new-chat page opened inside that
	// window would still list the deleted chat in Recent.
	invalidateHomeSummary(user.id);

	return json({
		success: true,
		deletedArtifactIds: deleted.deletedArtifactIds,
		preservedArtifactIds: deleted.preservedArtifactIds,
	});
};
