import { json } from "@sveltejs/kit";
import { isProviderModelId } from "$lib/model-types";
import { requireAuth } from "$lib/server/auth/hooks";
import { carryOverConversation } from "$lib/server/services/conversations";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = async (event) => {
	requireAuth(event);
	const { modelId } = (await event.request.json().catch(() => null)) ?? {};
	if (
		modelId !== "model1" &&
		modelId !== "model2" &&
		!(typeof modelId === "string" && isProviderModelId(modelId))
	) {
		return json({ error: "Invalid model" }, { status: 400 });
	}
	try {
		const conversation = await carryOverConversation({
			userId: event.locals.user.id,
			conversationId: event.params.id,
			modelId,
			signal: event.request.signal,
		});
		return conversation
			? json({ conversation }, { status: 201 })
			: json({ error: "Chat not found" }, { status: 404 });
	} catch (error) {
		console.warn("[CARRY_OVER] Could not start chat", {
			conversationId: event.params.id,
			error,
		});
		return json({ error: "Summary unavailable" }, { status: 409 });
	}
};
