import { recordMessageAnalytics } from "$lib/server/services/analytics";
import {
	clearConversationDraft,
	getConversationDraft,
} from "$lib/server/services/conversation-drafts";
import { refreshConversationSummary } from "$lib/server/services/conversation-summaries";
import {
	attachArtifactsToMessage,
	createGeneratedOutputArtifact,
	getArtifactsForUser,
	getConversationWorkingSet,
	listConversationSourceArtifactIds,
	refreshConversationWorkingSet,
	resolveConversationProjectFiles,
	upsertWorkCapsule,
} from "$lib/server/services/knowledge";
import { parseWorkingDocumentMetadata } from "$lib/server/services/knowledge/store";
import { recordMemoryBehaviorEvent } from "$lib/server/services/memory-behavior-log";
import { runUserMemoryMaintenance } from "$lib/server/services/memory-maintenance";
import {
	buildAssistantEvidenceSummary,
	countProjectFilesRead,
	type TurnArtifactRef,
} from "$lib/server/services/message-evidence";
import {
	updateMessageEvidence,
	updateMessageWebCitationAudit,
} from "$lib/server/services/messages";
import type { ToolCallEntry } from "$lib/server/services/messages-types";
import {
	attachContinuityToTaskState,
	getContextDebugState,
	getConversationTaskState,
	updateTaskStateCheckpoint,
} from "$lib/server/services/task-state";
import { buildWebCitationAudit } from "$lib/server/services/web-citation-audit";
import { extractCitedCanonicalWebUrls } from "$lib/server/services/web-grounding";
import { resolveWorkingDocumentSelection } from "$lib/server/services/working-document-selection";
import { artifactCallOf } from "$lib/shared/artifacts/artifact-calls";
import { isShippedArtifactKind } from "$lib/shared/artifacts/kinds";
import { errorForLog } from "../error-cause";
import { usesNativeMemory } from "../memory-profile/chat-delivery";
import { ensureConversationTitle } from "./conversation-title";
import { persistAssistantRailSummary } from "./rail-summary";
import {
	type PersistAssistantEvidenceParams,
	type PersistAssistantTurnStateParams,
	type PersistAssistantTurnStateResult,
	type RunPostTurnTasksParams,
	turnLogPrefix,
	type WorkCapsuleSummary,
	type WorkingSetItem,
} from "./types";

/**
 * Names a conversation that has no title yet. Started, not awaited: a turn must
 * not wait for a small model call, nor fail with one, and a title that cannot be
 * made leaves the next turn to try.
 */
export function nameConversationAfterTurn(params: {
	turnKind: PersistAssistantEvidenceParams["turnKind"];
	userId: string;
	conversationId: string;
}): void {
	const { turnKind, userId, conversationId } = params;
	void ensureConversationTitle({ userId, conversationId }).catch((error) => {
		console.error(`${turnLogPrefix(turnKind)} Conversation title failed`, {
			conversationId,
			error: errorForLog(error),
		});
	});
}

async function refreshWorkingSetWithAttachments(params: {
	userId: string;
	conversationId: string;
	messageId: string;
	normalizedMessage: string;
	attachmentIds: string[];
}): Promise<WorkingSetItem[] | undefined> {
	if (params.attachmentIds.length === 0) return undefined;

	await attachArtifactsToMessage({
		userId: params.userId,
		conversationId: params.conversationId,
		messageId: params.messageId,
		artifactIds: params.attachmentIds,
	});

	return refreshConversationWorkingSet({
		userId: params.userId,
		conversationId: params.conversationId,
		message: params.normalizedMessage,
		attachmentIds: params.attachmentIds,
	});
}

export async function persistUserTurnAttachments(params: {
	userId: string;
	conversationId: string;
	messageId: string;
	normalizedMessage: string;
	attachmentIds: string[];
}): Promise<WorkingSetItem[] | undefined> {
	return refreshWorkingSetWithAttachments(params);
}

// Split out from persistAssistantTurnState (ADR-0042 amendment) so the
// analytics/timing-marks write does not depend on the full turn-state
// projection (working set, task-state checkpoint, document refinement, ...)
// running. finalizeChatTurn calls this directly for turns that skip that
// heavier projection (e.g. a stopped stream) so partial stream-timeline marks
// still get persisted. Side-effect-safe by construction: every failure here
// is caught and logged, never rethrown, per the ADR-0042 invariant that
// telemetry can never fail or alter a turn.
export async function recordAssistantTurnAnalytics(params: {
	userId: string;
	conversationId: string;
	assistantMessageId: string;
	analytics: PersistAssistantTurnStateParams["analytics"];
}): Promise<void> {
	const analytics = params.analytics ?? null;
	if (!analytics) return;
	// Incognito conversations are saved-but-untracked: skip usage/cost
	// analytics for this turn while still persisting everything else.
	const { isConversationIncognito } = await import("../memory-controls");
	const incognito = await isConversationIncognito(params.conversationId).catch(
		() => false,
	);
	if (incognito) return;
	await recordMessageAnalytics({
		messageId: params.assistantMessageId,
		conversationId: params.conversationId,
		userId: params.userId,
		turnSegmentId: analytics.turnSegmentId,
		model: analytics.model,
		modelDisplayName: analytics.modelDisplayName,
		promptTokens: analytics.promptTokens,
		completionTokens: analytics.completionTokens,
		reasoningTokens: analytics.reasoningTokens,
		generationTimeMs: analytics.generationTimeMs,
		firstByteMs: analytics.firstByteMs,
		firstThinkingMs: analytics.firstThinkingMs,
		firstTokenMs: analytics.firstTokenMs,
		providerUsage: analytics.providerUsage,
	}).catch((err) => {
		console.error("[ANALYTICS] Failed to record message analytics:", err);
	});
}

/**
 * A landed turn clears the conversation's saved draft only when that draft is
 * the text the turn sent. The browser deletes the draft itself when the composer
 * sends, and again once the saves on their way have been answered; this is the
 * backstop for a draft save that lands later all the same, which a reload would
 * bring back as the message already sent. Any other saved text stays, as the
 * words typed while the reply was coming. A draft that cannot be read or cleared
 * never fails the turn.
 */
async function clearDraftTheTurnSent(params: {
	userId: string;
	conversationId: string;
	sentMessage: string;
}): Promise<void> {
	// No text is no match: a draft that holds only files has an empty text too.
	const sent = params.sentMessage.trim();
	if (!sent) return;
	try {
		const draft = await getConversationDraft(
			params.userId,
			params.conversationId,
		);
		if (draft?.draftText.trim() !== sent) return;
		await clearConversationDraft(params.userId, params.conversationId);
	} catch {
		// The turn has landed whatever happened here: the draft is left as it was.
	}
}

export async function persistAssistantTurnState(
	params: PersistAssistantTurnStateParams,
): Promise<PersistAssistantTurnStateResult> {
	await recordAssistantTurnAnalytics({
		userId: params.userId,
		conversationId: params.conversationId,
		assistantMessageId: params.assistantMessageId,
		analytics: params.analytics,
	});

	const sourceArtifactIds =
		params.attachmentIds.length > 0
			? params.attachmentIds
			: await listConversationSourceArtifactIds(
					params.userId,
					params.conversationId,
				);
	const outputArtifact = await createGeneratedOutputArtifact({
		userId: params.userId,
		conversationId: params.conversationId,
		messageId: params.assistantMessageId,
		content: params.assistantResponse,
		sourceArtifactIds,
	});
	const workCapsule = (await upsertWorkCapsule({
		userId: params.userId,
		conversationId: params.conversationId,
	})) as WorkCapsuleSummary;
	const activeDocumentArtifact = params.activeDocumentArtifactId
		? ((
				await getArtifactsForUser(params.userId, [
					params.activeDocumentArtifactId,
				]).catch(() => [])
			)[0] ?? null)
		: null;
	const documentRefinementSelection = activeDocumentArtifact
		? resolveWorkingDocumentSelection({
				artifacts: [activeDocumentArtifact],
				message: params.normalizedMessage,
				attachmentIds: params.attachmentIds,
				activeDocumentArtifactId: activeDocumentArtifact.id,
				currentConversationId: params.conversationId,
			})
		: null;
	const activeWorkingSet = await refreshConversationWorkingSet({
		userId: params.userId,
		conversationId: params.conversationId,
		message: params.normalizedMessage,
		activeDocumentArtifactId: params.activeDocumentArtifactId,
		selectedGeneratedArtifactId: outputArtifact?.id ?? null,
	}).catch(async () =>
		getConversationWorkingSet(params.userId, params.conversationId),
	);
	let taskState = await updateTaskStateCheckpoint({
		userId: params.userId,
		conversationId: params.conversationId,
		message: params.normalizedMessage,
		assistantResponse: params.assistantResponse,
		attachmentIds: params.attachmentIds,
		promptArtifactIds: params.contextStatus?.workingSetArtifactIds ?? [],
		userMessageId: params.userMessageId ?? null,
		assistantMessageId: params.assistantMessageId,
	}).catch(async () =>
		getConversationTaskState(params.userId, params.conversationId),
	);

	taskState = await attachContinuityToTaskState(
		params.userId,
		taskState ?? null,
	).catch(() => taskState ?? null);
	const shouldRecordDocumentRefinement = activeDocumentArtifact
		? !documentRefinementSelection?.reset.hasSignal &&
			documentRefinementSelection?.currentDocument?.artifactId ===
				activeDocumentArtifact.id &&
			documentRefinementSelection.taskEvidence.workingDocumentProtectedArtifactIds.includes(
				activeDocumentArtifact.id,
			)
		: false;
	if (activeDocumentArtifact && shouldRecordDocumentRefinement) {
		const documentMetadata = parseWorkingDocumentMetadata(
			activeDocumentArtifact.metadata,
		);
		const behaviorSubjectId =
			documentMetadata.documentFamilyId ?? activeDocumentArtifact.id;
		await recordMemoryBehaviorEvent({
			eventKey: `document_refined:${behaviorSubjectId}:${params.assistantMessageId}`,
			userId: params.userId,
			conversationId: params.conversationId,
			messageId: params.assistantMessageId,
			domain: "document",
			eventType: "document_refined",
			subjectId: behaviorSubjectId,
			relatedId: activeDocumentArtifact.id,
			payload: {
				artifactId: activeDocumentArtifact.id,
				documentFamilyId: documentMetadata.documentFamilyId ?? null,
				documentLabel:
					documentMetadata.documentLabel ?? activeDocumentArtifact.name,
				documentRole: documentMetadata.documentRole ?? null,
				explicitCorrection:
					documentRefinementSelection?.correction.hasSignal ?? false,
				generatedOutputArtifactId: outputArtifact?.id ?? null,
			},
		}).catch((error) =>
			console.error(
				"[MEMORY_EVENTS] Failed to record document refinement event:",
				error,
			),
		);
	}
	const contextDebug = await getContextDebugState(
		params.userId,
		params.conversationId,
	).catch(() => null);
	await clearDraftTheTurnSent({
		userId: params.userId,
		conversationId: params.conversationId,
		sentMessage: params.normalizedMessage,
	});

	return {
		activeWorkingSet,
		taskState,
		contextDebug,
		workCapsule,
	};
}

/**
 * What the turn made or changed, read off its own finished create_artifact /
 * edit_artifact calls — nothing is queried, so the row is a record of what the
 * turn did even for an item deleted since (its open path then says so, as the
 * chat card does, and Regenerate brings it back under the same id). One entry
 * per item, in the order the turn first touched it. The kind is the one the
 * tool wrote on a call that succeeded; only a kind that ships is named, so a
 * produced file (ruling 18) and Slides (ruling 69) are never listed.
 */
function turnArtifactsFromToolCalls(
	toolCalls: readonly ToolCallEntry[],
): TurnArtifactRef[] {
	const made = new Map<string, TurnArtifactRef>();
	for (const call of toolCalls) {
		const artifactCall = artifactCallOf(call);
		if (!artifactCall) continue;
		const { artifactKind, artifactTitle } = call.metadata ?? {};
		if (!isShippedArtifactKind(artifactKind)) continue;
		const title =
			(typeof artifactTitle === "string" ? artifactTitle.trim() : "") ||
			(typeof artifactCall.input.title === "string"
				? artifactCall.input.title.trim()
				: "");
		if (!title) continue;
		made.set(artifactCall.artifactId, {
			artifactId: artifactCall.artifactId,
			artifactKind,
			title,
		});
	}
	return [...made.values()];
}

export async function persistAssistantEvidence(
	params: PersistAssistantEvidenceParams,
): Promise<void> {
	try {
		const doneToolCalls =
			params.toolCalls?.filter((tool) => tool.status === "done") ?? [];
		const currentAttachments =
			params.attachmentIds.length > 0
				? await getArtifactsForUser(params.userId, params.attachmentIds)
				: [];
		// The URLs the model actually cited drive which web sources are shown as
		// "used" (vs "also found") — not the reranker's relevance score.
		const citedCanonicalWebUrls = extractCitedCanonicalWebUrls(
			params.assistantResponse,
		);
		// Workspaces Slice E — the conversation's project and the files it
		// knows, read here because this is the only step that holds the turn's
		// selected evidence, its finished tool calls and the project's links
		// together. A conversation outside a project resolves to null and the
		// evidence is unchanged.
		const contextDebug =
			params.contextDebug ?? params.initialContextDebug ?? null;
		const projectFiles = await resolveConversationProjectFiles({
			userId: params.userId,
			conversationId: params.conversationId,
		}).catch(() => null);
		const messageEvidence = await buildAssistantEvidenceSummary({
			userId: params.userId,
			message: params.normalizedMessage,
			taskState: params.taskState ?? params.initialTaskState ?? null,
			contextStatus: params.contextStatus ?? null,
			contextDebug,
			contextTraceSections: params.contextTraceSections,
			toolCalls: doneToolCalls,
			currentAttachments,
			citedCanonicalWebUrls,
			projectFiles,
			turnArtifacts: turnArtifactsFromToolCalls(doneToolCalls),
		});
		const webCitationAudit =
			params.webCitationAudit === undefined
				? buildWebCitationAudit({
						assistantResponse: params.assistantResponse,
						toolCalls: doneToolCalls,
					})
				: params.webCitationAudit;
		await updateMessageEvidence(params.assistantMessageId, {
			evidenceSummary: messageEvidence,
			evidenceStatus: messageEvidence ? "ready" : "none",
			// How many of the project's files this turn actually read — the ones
			// selected as evidence and the ones a tool read — for the Info
			// popover's row. Written in the same metadata write as the evidence
			// itself, since the number is a statement about it.
			projectFilesRead: countProjectFilesRead({
				contextDebug,
				toolCalls: doneToolCalls,
				projectFiles,
			}),
		});
		await updateMessageWebCitationAudit(
			params.assistantMessageId,
			webCitationAudit,
		);
		if (
			webCitationAudit &&
			webCitationAudit.status !== "passed" &&
			webCitationAudit.status !== "none"
		) {
			console.warn(
				`${turnLogPrefix(params.turnKind)} Web citation audit warning`,
				{
					conversationId: params.conversationId,
					assistantMessageId: params.assistantMessageId,
					status: webCitationAudit.status,
					retrievedSourceCount: webCitationAudit.retrievedSourceCount,
					citedUrlCount: webCitationAudit.citedUrlCount,
					unsupportedCitationCount: webCitationAudit.unsupportedCitationCount,
				},
			);
		}
	} catch (error) {
		console.error(
			`${turnLogPrefix(params.turnKind)} Failed to persist assistant evidence summary:`,
			error,
		);
		await updateMessageEvidence(params.assistantMessageId, {
			evidenceStatus: "failed",
		}).catch(() => undefined);
	}
}

export async function runPostTurnTasks(
	params: RunPostTurnTasksParams,
): Promise<void> {
	const postTurnTasks: Promise<unknown>[] = [];
	if (!params.skipAssistantProseMemoryIntake) {
		postTurnTasks.push(
			(async () => {
				if (usesNativeMemory(params.userId)) {
					return;
				}
				// The Memory Judge owns the entire post-turn intake decision — the
				// master-gate check, the explicit/marathon/idle tier policy, the
				// dirty-ledger safety net, and the D1/D2 watermark invariants. This
				// finalizer just hands it the finished turn.
				const { judgeFinishedTurn } = await import("../memory-judge/dispatch");
				await judgeFinishedTurn({
					userId: params.userId,
					conversationId: params.conversationId,
					userMessage: params.userMessage,
					userMessageId: params.userMessageId ?? null,
					assistantMessageId: params.assistantMessageId ?? null,
					assistantResponse: params.assistantResponse,
					assistantMirrorContent: params.assistantMirrorContent,
				});
			})().catch((err) =>
				console.error("[MEMORY_JUDGE] Post-turn trigger failed:", err),
			),
		);
	}

	// A1 (owner idea) — the durable, LLM-summarized jump-rail headline for this
	// assistant turn. Fire-and-forget in the deferred post-turn tail: it never
	// blocks or fails the turn (it skips short replies, is capped + timed, and
	// degrades to `null` on any failure), so the rail keeps its verbatim
	// truncation fallback until (or unless) a summary lands. Assistant turns
	// only (owner decision O-3).
	if (params.assistantMessageId && params.assistantResponse.trim()) {
		const railAssistantMessageId = params.assistantMessageId;
		postTurnTasks.push(
			(async () => {
				// Fix 1 (data-loss race) — the rail-summary write shares the
				// unsynchronized metadataJson RMW with the evidence/webCitationAudit
				// writes. Observe the evidence write settled first so the rail step's
				// own write never interleaves with them (it reads their committed
				// metadata). On the stream path the whole tail already runs after
				// evidence, so this barrier is already resolved; on the send path,
				// where the tail runs concurrently, this is what actually orders the
				// rail write after evidence. Errors in the evidence write are the
				// evidence step's own to log — here we only need the write ordering,
				// so a rejected barrier is swallowed and the rail step proceeds.
				await params.evidenceWriteBarrier?.catch(() => undefined);
				await persistAssistantRailSummary({
					userId: params.userId,
					conversationId: params.conversationId,
					assistantMessageId: railAssistantMessageId,
					assistantResponse: params.assistantResponse,
					responseLanguage: params.responseLanguage,
				});
			})().catch((error) =>
				console.error(
					`${turnLogPrefix(params.turnKind)} Rail summary generation failed:`,
					error,
				),
			),
		);
	}

	const summaryRefreshTask =
		params.userMessage.trim() && params.assistantResponse.trim()
			? refreshConversationSummary({
					userId: params.userId,
					conversationId: params.conversationId,
					userMessage: params.userMessage,
					assistantResponse: params.assistantResponse,
					startedResetGeneration: params.startedResetGeneration,
				}).catch((error) =>
					console.error(
						`${turnLogPrefix(params.turnKind)} Conversation summary refresh failed:`,
						error,
					),
				)
			: Promise.resolve();

	try {
		await Promise.allSettled([...postTurnTasks, summaryRefreshTask]);
		void runUserMemoryMaintenance(
			params.userId,
			params.maintenanceReason,
		).catch((error) =>
			console.error(
				`${turnLogPrefix(params.turnKind)} Post-turn memory maintenance failed:`,
				error,
			),
		);
	} catch (error) {
		console.error(
			`${turnLogPrefix(params.turnKind)} Post-turn memory maintenance failed:`,
			error,
		);
	}
}
