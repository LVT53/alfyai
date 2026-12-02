import { error, redirect } from "@sveltejs/kit";
import { browser } from "$app/environment";
import { hasPendingConversationMessage } from "$lib/client/conversation-session";
import type { PendingWrite } from "$lib/server/services/connections/pending-write-dto";
import type { ConversationDetail } from "$lib/server/services/conversation-detail/types";
import type { AskQuestionDto } from "$lib/shared/ask-user";
import { signInLocation } from "$lib/shared/sign-in-navigation";
import type { PageLoad } from "./$types";

// Issue 7.5 — pending writes are NOT part of ConversationDetail (a separate,
// dedicated endpoint per the write-confirm-card brief), so they're fetched
// in parallel with the main detail request rather than embedded in it. A
// failure here degrades to an empty list rather than redirecting/erroring
// the whole page load — a missing write-confirm card is recoverable (the
// user can still see it after a refresh once the endpoint is healthy again);
// a failed conversation-detail load is not.
async function loadPendingWrites(
	conversationId: string,
	fetchImpl: typeof fetch,
): Promise<PendingWrite[]> {
	try {
		const res = await fetchImpl(
			`/api/conversations/${conversationId}/pending-writes`,
		);
		if (!res.ok) return [];
		const payload = (await res.json()) as { pendingWrites?: PendingWrite[] };
		return Array.isArray(payload.pendingWrites) ? payload.pendingWrites : [];
	} catch {
		return [];
	}
}

// "Ask me first" — the questions Alfy asked in this chat are rows of their own
// (the card is drawn from them, never from the stream), so they ride beside the
// pending writes: fetched in parallel with the detail, and a failure degrades to
// an empty list for the same reason. A card that is missing here is recoverable
// (the page reads the questions again after every turn and every read of the
// chat); a conversation detail that fails to load is not. A plain fetch, as
// above: this load runs on the server too, where the client API wrapper's
// session bookkeeping has no tab to belong to.
async function loadQuestions(
	conversationId: string,
	fetchImpl: typeof fetch,
): Promise<AskQuestionDto[]> {
	try {
		const res = await fetchImpl(
			`/api/conversations/${conversationId}/questions`,
		);
		if (!res.ok) return [];
		const payload = (await res.json()) as { questions?: AskQuestionDto[] };
		return Array.isArray(payload.questions) ? payload.questions : [];
	} catch {
		return [];
	}
}

export const load: PageLoad = async ({
	params,
	fetch,
	url,
	parent,
	depends,
}) => {
	const { conversationId } = params;
	depends(`app:conversation-detail:${conversationId}`);
	const useBootstrap =
		url.searchParams.get("view") === "bootstrap" ||
		(browser && typeof window !== "undefined"
			? hasPendingConversationMessage(conversationId)
			: false);
	// O1 — request the fully-assembled detail directly instead of a cheap
	// "first-render" payload that the page then always followed up with a
	// second, full client-side fetch (`sidecarPending` was unconditionally
	// `true` for "first-render"). That made every conversation open read and
	// re-assemble the conversation detail twice. Requesting "full" here
	// (now backed by a bounded, not full-history, message window — see
	// `getConversationDetail`) makes this the only detail read the open
	// needs. "bootstrap" is untouched: a brand-new conversation with no
	// persisted messages yet has nothing for "full" to assemble.
	const detailView = useBootstrap ? "bootstrap" : "full";

	const detailPromise = fetch(
		`/api/conversations/${conversationId}?view=${detailView}`,
	);
	const pendingWritesPromise = loadPendingWrites(conversationId, fetch);
	const questionsPromise = loadQuestions(conversationId, fetch);
	const parentDataPromise = parent();
	const [parentData, res, pendingWrites, questions] = await Promise.all([
		parentDataPromise,
		detailPromise,
		pendingWritesPromise,
		questionsPromise,
	]);

	if (res.status === 401) {
		redirect(
			303,
			signInLocation(url.pathname + url.search, url.origin, {
				session: "expired",
			}),
		);
	}
	if (res.status === 404) {
		error(404, { message: "Conversation not found", resource: "chat" });
	}
	if (!res.ok) {
		error(res.status);
	}

	const detail: ConversationDetail = await res.json();

	return {
		...parentData,
		conversation: detail.conversation,
		messages: detail.messages,
		hasMoreMessages: detail.hasMoreMessages ?? false,
		attachedArtifacts: detail.attachedArtifacts ?? [],
		activeWorkingSet: detail.activeWorkingSet ?? [],
		contextStatus: detail.contextStatus ?? null,
		taskState: detail.taskState ?? null,
		contextDebug: detail.contextDebug ?? null,
		draft: detail.draft ?? null,
		forkOrigin: detail.forkOrigin ?? null,
		bootstrap: detail.bootstrap ?? false,
		generatedFiles: detail.generatedFiles ?? [],
		fileProductionJobs: detail.fileProductionJobs ?? [],
		artifacts: detail.artifacts ?? [],
		imageCards: detail.imageCards ?? [],
		videoCards: detail.videoCards ?? [],
		deletedArtifactIds: detail.deletedArtifactIds ?? [],
		unreachableArtifactIds: detail.unreachableArtifactIds ?? [],
		atlasJobs: detail.atlasJobs ?? [],
		atlasAvailability: detail.atlasAvailability ?? null,
		contextCompressionSnapshots: detail.contextCompressionSnapshots ?? [],
		totalCostUsdMicros: detail.totalCostUsdMicros,
		totalTokens: detail.totalTokens,
		sidecarPending: detail.sidecarPending ?? false,
		pendingWrites,
		questions,
	};
};
