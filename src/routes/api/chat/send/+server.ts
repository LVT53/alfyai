import { randomUUID } from "node:crypto";
import { json } from "@sveltejs/kit";
import { eq } from "drizzle-orm";
import { buildMessageUserIntent } from "$lib/message-user-intent";
import { requireAuth } from "$lib/server/auth/hooks";
import { getConfig } from "$lib/server/config-store";
import { db } from "$lib/server/db";
import { atlasJobs } from "$lib/server/db/schema";
import {
	cancelAtlasJob,
	linkAtlasJobAssistantMessage,
	submitAtlasJobIntake,
} from "$lib/server/services/atlas";
import { logAttachmentTrace } from "$lib/server/services/attachment-trace";
import {
	checkStreamCapacity,
	classifyStreamErrorCause,
	FileAssociationFinalizationError,
	finalizeChatTurn,
	findWaitingQuestionRefusal,
	normalizeAssistantOutputWithSkillControl,
	type ParsedChatTurnRequest,
	parseChatTurnRequest,
	preflightAtlasTurnSources,
	preflightChatTurn,
	resolveTurnReplyLanguage,
	runBoundedPlainTurn,
	runPlainNormalChatSendModel,
} from "$lib/server/services/chat-turn";
import { recordCompletedTurnContextUsage } from "$lib/server/services/chat-turn/context-usage";
import { listPendingWritesForConversation } from "$lib/server/services/connections/pending-writes";
import { touchConversation } from "$lib/server/services/conversations";
import { errorForLog } from "$lib/server/services/error-cause";
import {
	createArtifactLink,
	isAttachmentReadinessError,
} from "$lib/server/services/knowledge";
import type { SupportedLanguage } from "$lib/server/services/language";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import { captureMemoryTurnAcceptance } from "$lib/server/services/memory-profile/chat-delivery";
import { getCurrentMemoryResetGeneration } from "$lib/server/services/memory-profile/reset-generation";
import type { ToolCallEntry } from "$lib/server/services/messages-types";
import { getPersonalityProfile } from "$lib/server/services/personality-profiles";
import { applyWebCitationQualityGate } from "$lib/server/services/web-citation-audit";
import { FRIENDLY_STREAM_ERRORS } from "$lib/services/stream-protocol";
import { projectNormalChatFinalization } from "$lib/shared/normal-chat-completion";
import { estimateTokenCount } from "$lib/utils/tokens";
import type { RequestHandler } from "./$types";

type PreflightChatTurnResult = Awaited<ReturnType<typeof preflightChatTurn>>;
type SendTurn = Extract<PreflightChatTurnResult, { ok: true }>["value"];

// "Ask me first": a chat that holds a saved question that waits takes no new
// message, from either branch of this route (the page reads the questions again and
// puts the words back in the draft).
async function refuseWhileQuestionWaits(
	userId: string,
	conversationId: string,
): Promise<Response | null> {
	const waiting = await findWaitingQuestionRefusal({ userId, conversationId });
	return waiting
		? json(
				{ error: waiting.error, code: waiting.code },
				{ status: waiting.status },
			)
		: null;
}

export const POST: RequestHandler = async (event) => {
	requireAuth(event);
	const user = event.locals.user;
	if (!user) {
		return json({ error: "Unauthorized" }, { status: 401 });
	}

	const runtimeConfig = getConfig();
	const parsedRequest = await parseChatTurnRequest(
		event.request,
		runtimeConfig,
		"send",
	);
	if (!parsedRequest.ok) {
		return json(
			{ error: parsedRequest.error.error, code: parsedRequest.error.code },
			{ status: parsedRequest.error.status },
		);
	}

	if (parsedRequest.value.atlasMode) {
		const atlasRefused = await refuseWhileQuestionWaits(
			user.id,
			parsedRequest.value.conversationId,
		);
		if (atlasRefused) return atlasRefused;
		return runAtlasSendTurn({
			user,
			turn: parsedRequest.value,
			signal: event.request.signal,
		});
	}

	const capacityResponse = buildChatSendCapacityResponse(
		checkStreamCapacity(user.id),
		user.id,
	);
	if (capacityResponse) {
		return capacityResponse;
	}
	const deadlineAt =
		Date.now() +
		(Number.isFinite(runtimeConfig.requestTimeoutMs) &&
		runtimeConfig.requestTimeoutMs > 0
			? runtimeConfig.requestTimeoutMs
			: 300000);
	let turn: SendTurn | undefined;
	try {
		const prepared = await runBoundedPlainTurn(
			runtimeConfig.requestTimeoutMs,
			async (guard) => {
				const sendRefused = await guard.wait(
					refuseWhileQuestionWaits(user.id, parsedRequest.value.conversationId),
				);
				if (sendRefused) return { response: sendRefused };

				const preflight = await guard.wait(
					preflightChatTurn({
						userId: user.id,
						request: parsedRequest.value,
						// A send the client already abandoned must not keep a server task
						// polling the extraction ledger for the rest of the preflight budget.
						signal: AbortSignal.any([event.request.signal, guard.signal]),
					}),
				);
				if (!preflight.ok) {
					return {
						response: json(
							{
								error: preflight.error.error,
								code: preflight.error.code,
								attachmentIds: preflight.error.attachmentIds,
								// Present only for the two extraction refusals; it carries the
								// status and error code per attachment so the composer can
								// translate the message instead of echoing the server's English.
								attachmentExtraction: preflight.error.attachmentExtraction,
								attachmentReadiness: preflight.error.attachmentReadiness,
							},
							{ status: preflight.error.status },
						),
					};
				}

				return preflight;
			},
			deadlineAt,
		);
		if (prepared.state !== "complete")
			throw new Error("Unexpected preflight persistence");
		if ("response" in prepared.value) return prepared.value.response;
		turn = prepared.value.value;

		return await runStandardSendTurn({
			user,
			turn,
			runtimeConfig,
			deadlineAt,
		});
	} catch (error) {
		console.error("Normal Chat Model Run send error", {
			conversationId: turn?.conversationId ?? null,
			error: errorForLog(error),
			...(error instanceof FileAssociationFinalizationError
				? {
						assistantMessageId: error.assistantMessageId,
						normalChatFinalization: error.normalChatFinalization,
					}
				: {}),
		});
		if (turn?.attachmentTraceId) {
			logAttachmentTrace("send_failure", {
				traceId: turn.attachmentTraceId,
				conversationId: turn.conversationId,
				attachmentIds: turn.attachmentIds,
				error: errorForLog(error),
			});
		}
		if (isAttachmentReadinessError(error)) {
			return json(
				{
					error: error.message,
					code: error.code,
					attachmentIds: error.attachmentIds,
				},
				{ status: error.status },
			);
		}
		// E1 — a single hard-coded English sentence used to be the only thing
		// this catch-all returned. `code` is now a stable errorKey drawn from
		// the same seam the stream path uses (classifyStreamErrorCause /
		// StreamErrorCode), matching every other error response in this file
		// (preflight/Atlas/attachment-readiness errors already carry `code`),
		// instead of inventing a parallel code type. `error` stays the
		// existing FRIENDLY_STREAM_ERRORS default text for callers that only
		// read that field today; localizing `code` into final copy is an E2
		// (client) concern.
		const errorKey = classifyStreamErrorCause(error);
		return json(
			{
				error: FRIENDLY_STREAM_ERRORS[errorKey],
				code: errorKey,
				...(error instanceof FileAssociationFinalizationError
					? {
							assistantMessageId: error.assistantMessageId,
							response: { text: error.finalContent },
							normalChatFinalization: error.normalChatFinalization,
							modelCompletion: error.modelCompletion,
							completion: projectNormalChatFinalization(
								error.modelCompletion,
								error.normalChatFinalization,
							),
						}
					: {}),
			},
			{ status: 502 },
		);
	}
};

async function runAtlasSendTurn({
	user,
	turn,
	signal,
}: {
	user: {
		id: string;
		displayName: string | null;
		email: string | null;
		uiLanguage?: SupportedLanguage;
	};
	turn: ParsedChatTurnRequest;
	signal?: AbortSignal;
}): Promise<Response> {
	if (!turn.atlasProfile) {
		return json(
			{
				error: "atlasProfile must be one of overview, in-depth, or exhaustive",
				code: "INVALID_ATLAS_PROFILE",
			},
			{ status: 400 },
		);
	}
	if (!turn.clientAtlasTurnId) {
		return json(
			{
				error: "clientAtlasTurnId is required for Atlas turns",
				code: "MISSING_CLIENT_ATLAS_TURN_ID",
			},
			{ status: 400 },
		);
	}
	const config = getConfig();
	// The kickoff message and these errors are the app's own words, not a reply
	// the model wrote: they follow the account's UI language, like every other
	// piece of chrome. (The report's own language is read from the question by
	// the Atlas pipeline at job start, not decided here.)
	const chromeLanguage: SupportedLanguage = user.uiLanguage ?? "en";
	if (config.atlasWorkerEnabled === false) {
		return json(
			{
				error:
					chromeLanguage === "hu"
						? "Az Atlas jelenleg ki van kapcsolva."
						: "Atlas is currently disabled.",
				code: "ATLAS_DISABLED",
			},
			{ status: 503 },
		);
	}
	if (!config.parallelApiKey?.trim()) {
		return json(
			{
				error:
					chromeLanguage === "hu"
						? "Az Atlas használatához be kell állítani a Parallel keresést."
						: "Atlas requires Parallel search to be configured.",
				code: "ATLAS_PARALLEL_REQUIRED",
			},
			{ status: 503 },
		);
	}

	let createdAtlasJobId: string | null = null;
	try {
		const atlasPreflight = await preflightAtlasTurnSources({
			userId: user.id,
			request: turn,
			signal,
		});
		if (!atlasPreflight.ok) {
			return json(
				{
					error: atlasPreflight.error.error,
					code: atlasPreflight.error.code,
					attachmentIds: atlasPreflight.error.attachmentIds,
					attachmentExtraction: atlasPreflight.error.attachmentExtraction,
					attachmentReadiness: atlasPreflight.error.attachmentReadiness,
				},
				{ status: atlasPreflight.error.status },
			);
		}
		// D1 routing: every new job runs on pipeline v3 (ADR 0062 amendment). The
		// parent lookup stays only for validation — a lifecycle child no longer
		// inherits the parent's pipeline, and an old v1/v2 family's next action
		// simply moves it onto v3. The parent must belong to THIS conversation:
		// an incognito parent must never seed a report into another chat.
		if (turn.atlasAction !== "create" && turn.parentAtlasId) {
			const [parentJob] = await db
				.select({
					id: atlasJobs.id,
					userId: atlasJobs.userId,
					conversationId: atlasJobs.conversationId,
					status: atlasJobs.status,
				})
				.from(atlasJobs)
				.where(eq(atlasJobs.id, turn.parentAtlasId))
				.limit(1);
			if (
				!parentJob ||
				parentJob.userId !== user.id ||
				parentJob.status !== "succeeded"
			) {
				return json(
					{
						error:
							"The parent Atlas report must be completed successfully before continuing, forking, or revising.",
					},
					{ status: 409 },
				);
			}
			if (parentJob.conversationId !== turn.conversationId) {
				return json(
					{
						error: "The parent Atlas report must belong to this conversation.",
					},
					{ status: 409 },
				);
			}
		}
		const intake = await submitAtlasJobIntake({
			userId: user.id,
			conversationId: turn.conversationId,
			query: turn.normalizedMessage,
			profile: turn.atlasProfile,
			action: turn.atlasAction,
			parentAtlasJobId: turn.parentAtlasId,
			clientAtlasTurnId: turn.clientAtlasTurnId,
		});
		const assistantResponse = buildAtlasKickoffAssistantMessage({
			profile: intake.job.profile,
			language: chromeLanguage,
		});
		if (intake.reused && intake.job.assistantMessageId) {
			await touchConversation(user.id, turn.conversationId).catch(
				() => undefined,
			);
			return json({
				response: { text: assistantResponse },
				conversationId: turn.conversationId,
				atlasJob: intake.job,
				activeWorkingSet: undefined,
				taskState: undefined,
				contextDebug: undefined,
				generatedFiles: [],
			});
		}
		if (intake.reused && !intake.job.assistantMessageId) {
			await touchConversation(user.id, turn.conversationId).catch(
				() => undefined,
			);
			return json(
				{
					response: { text: assistantResponse },
					conversationId: turn.conversationId,
					atlasJob: intake.job,
					activeWorkingSet: undefined,
					taskState: undefined,
					contextDebug: undefined,
					generatedFiles: [],
				},
				{ status: 202 },
			);
		}
		createdAtlasJobId = intake.job.id;

		const completion = await finalizeChatTurn({
			turnKind: "send",
			turnOrigin: turn.turnOrigin,
			editSourceMessageId: turn.editSourceMessageId,
			responseLanguage: chromeLanguage,
			userId: user.id,
			conversationId: turn.conversationId,
			userMessageContent: turn.normalizedMessage,
			persistUserMessage: true,
			normalizedMessage: turn.normalizedMessage,
			upstreamMessage: turn.normalizedMessage,
			assistantResponse,
			assistantMetadata: {
				evidenceStatus: "not_applicable",
				atlas: {
					jobId: intake.job.id,
					status: intake.job.status,
					stage: intake.job.stage,
					profile: intake.job.profile,
					action: intake.job.action,
					reused: intake.reused,
				},
			},
			reasoningDepth: "thorough",
			attachmentIds: turn.attachmentIds,
			activeDocumentArtifactId: null,
			contextStatus: null,
			initialTaskState: null,
			initialContextDebug: null,
			analytics: {
				model: "atlas",
				modelDisplayName: "Atlas",
				promptTokens: estimateTokenCount(turn.normalizedMessage),
				completionTokens: estimateTokenCount(assistantResponse),
				generationTimeMs: undefined,
				providerUsage: null,
			},
			assistantMirrorContent: assistantResponse,
			maintenanceReason: "chat_send",
			toolCalls: [],
			contextTraceSections: [],
		});
		if (completion.userMessage?.id) {
			await snapshotAtlasLinkedSources({
				userId: user.id,
				conversationId: turn.conversationId,
				userMessageId: completion.userMessage.id,
				linkedSources: atlasPreflight.value.linkedSources,
			});
		}
		await touchConversation(user.id, turn.conversationId).catch(
			() => undefined,
		);
		const atlasJob =
			completion.assistantMessage?.id && !intake.job.assistantMessageId
				? await linkAtlasJobAssistantMessage({
						userId: user.id,
						conversationId: turn.conversationId,
						jobId: intake.job.id,
						assistantMessageId: completion.assistantMessage.id,
					}).catch((error) => {
						console.warn("[ATLAS] Failed to link kickoff assistant message", {
							conversationId: turn.conversationId,
							jobId: intake.job.id,
							error,
						});
						void cancelAtlasJob({
							userId: user.id,
							jobId: intake.job.id,
						});
						return intake.job;
					})
				: intake.job;
		// No wake here: linking the reply message is what makes the job claimable,
		// and the link wakes the job engine itself.

		return json({
			response: { text: assistantResponse },
			conversationId: turn.conversationId,
			atlasJob,
			activeWorkingSet: completion.turnState?.activeWorkingSet,
			taskState: completion.turnState?.taskState,
			contextDebug: completion.turnState?.contextDebug,
			generatedFiles: completion.generatedFiles,
		});
	} catch (error) {
		console.error("[ATLAS] Send kickoff failed:", error);
		if (createdAtlasJobId) {
			await cancelAtlasJob({
				userId: user.id,
				jobId: createdAtlasJobId,
			}).catch((cancelError) => {
				console.warn("[ATLAS] Failed to cancel failed kickoff job", {
					jobId: createdAtlasJobId,
					error: cancelError,
				});
			});
		}
		return json(
			{
				error:
					chromeLanguage === "hu"
						? "Nem sikerült elindítani az Atlast. Próbáld újra."
						: "Failed to start Atlas. Please try again.",
				code: "ATLAS_KICKOFF_FAILED",
			},
			{ status: 500 },
		);
	}
}

function buildAtlasKickoffAssistantMessage({
	profile: _profile,
	language: _language,
}: {
	profile: string;
	language: "en" | "hu";
}): string {
	return "";
}

async function snapshotAtlasLinkedSources(input: {
	userId: string;
	conversationId: string;
	userMessageId: string;
	linkedSources: LinkedContextSource[];
}): Promise<void> {
	for (const source of input.linkedSources) {
		await createArtifactLink({
			userId: input.userId,
			artifactId: source.displayArtifactId,
			relatedArtifactId: source.promptArtifactId,
			conversationId: input.conversationId,
			messageId: input.userMessageId,
			linkType: "linked_context_source",
		});
	}
}

function buildChatSendCapacityResponse(
	capacity: ReturnType<typeof checkStreamCapacity>,
	userId: string,
): Response | null {
	if (capacity.allowed) {
		return null;
	}

	console.warn("[CHAT_SEND] Rejected due to capacity", {
		userId,
		reason: capacity.reason,
		retryAfterSeconds: capacity.retryAfterSeconds,
		currentGlobalCount: capacity.currentGlobalCount,
		currentUserCount: capacity.currentUserCount,
	});

	return json(
		{
			error: "Server at capacity. Please try again later.",
			code: "CAPACITY_EXCEEDED",
			reason: capacity.reason,
			retryAfter: capacity.retryAfterSeconds,
		},
		{
			status: 503,
			headers: {
				"Retry-After": String(capacity.retryAfterSeconds ?? 10),
				"Cache-Control": "no-store",
			},
		},
	);
}

async function runStandardSendTurn({
	user,
	turn,
	runtimeConfig,
	deadlineAt,
}: {
	user: {
		id: string;
		displayName: string | null;
		email: string | null;
		uiLanguage?: SupportedLanguage;
	};
	turn: SendTurn;
	runtimeConfig: ReturnType<typeof getConfig>;
	deadlineAt: number;
}): Promise<Response> {
	const requestId = turn.streamId ?? randomUUID();
	const memoryAcceptance = captureMemoryTurnAcceptance(
		user.id,
		turn.conversationId,
	);
	const bounded = await runBoundedPlainTurn(
		runtimeConfig.requestTimeoutMs,
		async (guard) => {
			const upstreamMessage = turn.normalizedMessage;
			const pendingWriteIdsAtStart = await guard.wait(
				snapshotConversationPendingWrites({
					userId: user.id,
					conversationId: turn.conversationId,
				}),
			);
			const startedResetGeneration = await guard.wait(
				getCurrentMemoryResetGeneration(user.id),
			);
			const personalityPrompt = await guard.wait(
				resolvePersonalityPrompt(turn.personalityProfileId),
			);
			const modelRunResult = await guard.model(
				runPlainNormalChatSendModel({
					completionRequestId: requestId,
					completionDeadlineAt: guard.deadlineAt,
					retainCompletionForFinalization: true,
					signal: guard.signal,
					onToolActivity: guard.touch,
					onOutputEvent: guard.touch,
					userId: user.id,
					runtimeConfig,
					message: upstreamMessage,
					conversationId: turn.conversationId,
					modelId: turn.modelId,
					user: buildModelUser(user),
					attachmentIds: turn.attachmentIds,
					selection: turn.selection,
					activeDocumentArtifactId: turn.activeDocumentArtifactId,
					pictureRefs: turn.pictureRefs,
					imageMarks: turn.imageMarks,
					attachmentTraceId: turn.attachmentTraceId,
					pendingSkillInstructions: turn.appliedSkill?.instructionsEnvelope,
					personalityPrompt,
					thinkingMode: turn.thinkingMode,
					depthMetadata: turn.depthMetadata,
					forceWebSearch: turn.forceWebSearch,
					enabledConnectionCapabilities: turn.enabledConnectionCapabilities,
				}),
			);

			const modelRunArtifacts = normalizeModelRunOutput({
				runtimeConfig,
				turn,
				modelRunResultText: modelRunResult.text ?? "",
				modelRunResult,
			});
			const finalResponseText =
				modelRunArtifacts.citationGate.response ??
				modelRunArtifacts.responseText;
			// Post-turn prompt usage (provider-reported input tokens, else the
			// wrapper's full-prompt estimate) so the response's contextStatus reports
			// the real prompt size against the model's context window.
			const contextStatus =
				(await guard.wait(
					recordCompletedTurnContextUsage({
						userId: user.id,
						conversationId: turn.conversationId,
						contextStatus: modelRunResult.contextStatus,
						providerUsage: modelRunResult.providerUsage,
						estimatedPromptTokens: modelRunResult.estimatedPromptTokens,
						logPrefix: "[CHAT_SEND]",
					}),
				)) ?? null;

			const userIntent = buildMessageUserIntent({
				selection: turn.selection,
				skill: turn.appliedSkill
					? {
							id: turn.appliedSkill.skillId,
							displayName: turn.appliedSkill.skillDisplayName,
						}
					: null,
				forceWebSearch: turn.forceWebSearch,
			});

			// The language of the conversation for the person, named once after the reply
			// (chat-turn/reply-language.ts): the rail headline and the record on the
			// message follow it, not a guess made before the reply.
			const turnLanguage = await guard.wait(
				resolveTurnReplyLanguage({
					userId: user.id,
					conversationId: turn.conversationId,
					reply: finalResponseText,
					latestUserMessage: turn.normalizedMessage,
					uiLanguage: user.uiLanguage,
				}).catch(() => null),
			);

			const completion = await guard.finalize(
				finalizeChatTurn({
					persistenceSignal: guard.persistenceSignal,
					onPersistenceStarted: guard.onPersistenceStarted,
					completionTurn: modelRunResult.completionTurn,
					turnKind: "send",
					turnOrigin: turn.turnOrigin,
					editSourceMessageId: turn.editSourceMessageId,
					responseLanguage: turnLanguage?.language ?? user.uiLanguage ?? "en",
					userId: user.id,
					conversationId: turn.conversationId,
					userMessageContent: turn.normalizedMessage,
					persistUserMessage: true,
					normalizedMessage: turn.normalizedMessage,
					upstreamMessage,
					assistantResponse: finalResponseText,
					serverSegments: modelRunResult.serverSegments,
					assistantMetadata: {
						evidenceStatus: "pending",
						...(turnLanguage
							? {
									conversationLanguage: turnLanguage.language,
									replyLanguage: turnLanguage.reply,
								}
							: {}),
						modelDisplayName: modelRunArtifacts.effectiveModelDisplayName,
						...(modelRunArtifacts.citationGate.repair
							? { citationAudit: modelRunArtifacts.citationGate.repair }
							: {}),
						// What the USER chose for this turn (see $lib/message-user-intent.ts)
						// — the provenance line reads this, never the tool calls. Omitted
						// entirely when they chose nothing.
						...(userIntent ? { userIntent } : {}),
						// Which instruction scopes the prompt carried, for the Info popover.
						// Read off the run result — the model run is where the prepared
						// system prompt's sections were decided — so it is never re-read from
						// the user's settings here. Omitted entirely when nothing applied.
						...(modelRunResult.instructionsApplied
							? { instructionsApplied: modelRunResult.instructionsApplied }
							: {}),
						...modelRunArtifacts.normalizedAssistantOutput.metadata,
					},
					reasoningDepth: turn.reasoningDepth,
					depthMetadata: modelRunResult.depthMetadata ?? turn.depthMetadata,
					attachmentIds: turn.attachmentIds,
					userPictures: modelRunResult.userPictures,
					activeDocumentArtifactId: turn.activeDocumentArtifactId ?? null,
					contextStatus,
					initialTaskState: modelRunResult.taskState,
					initialContextDebug: modelRunResult.contextDebug,
					analytics: {
						model: modelRunArtifacts.effectiveModelId,
						modelDisplayName: modelRunArtifacts.effectiveModelDisplayName,
						promptTokens: estimateTokenCount(upstreamMessage),
						completionTokens: estimateTokenCount(finalResponseText),
						generationTimeMs: undefined,
						providerUsage: modelRunResult.providerUsage,
					},
					assistantMirrorContent: modelRunResult.text ?? "",
					maintenanceReason: "chat_send",
					startedResetGeneration,
					memoryAcceptance,
					toolCalls: modelRunArtifacts.finalToolCalls,
					skillUse: turn.appliedSkill
						? { displayName: turn.appliedSkill.skillDisplayName }
						: null,
					contextTraceSections: modelRunResult.contextTraceSections,
					webCitationAudit: modelRunArtifacts.citationGate.audit,
					generatedOutputReconciliation: {
						fileProductionToolCalls:
							modelRunResult.normalChatToolCalls ??
							modelRunResult.toolCalls ??
							modelRunResult.prefetchedToolCalls,
						pendingWriteIdsAtStart,
					},
				}),
			);
			await guard.wait(
				touchConversation(user.id, turn.conversationId).catch(() => undefined),
			);

			const terminal = modelRunResult.completionTurn?.getSnapshot()?.completion;
			return json({
				...(terminal ? { completion: terminal } : {}),
				...(terminal &&
				["incomplete", "failed", "stopped"].includes(terminal.outcome)
					? {
							warning: {
								code: "normal_chat_completion",
								outcome: terminal.outcome,
								stopCause: terminal.stopCause,
							},
						}
					: {}),
				response: { text: finalResponseText },
				conversationId: turn.conversationId,
				contextStatus,
				activeWorkingSet: completion.turnState?.activeWorkingSet,
				taskState: completion.turnState?.taskState,
				contextDebug: completion.turnState?.contextDebug,
				generatedFiles: completion.generatedFiles,
			});
		},
		deadlineAt,
	);
	return bounded.state === "complete"
		? bounded.value
		: json(
				{
					status: "pending",
					streamId: requestId,
					conversationId: turn.conversationId,
					segmentId: bounded.segmentId,
					observation: {
						version: 1,
						state: "pending",
						streamId: requestId,
						conversationId: turn.conversationId,
						turnId: bounded.segmentId,
						segmentId: bounded.segmentId,
					},
				},
				{ status: 202, headers: { "Cache-Control": "no-store" } },
			);
}

// Issue 7.5 — same "snapshot at turn start" pattern as
// snapshotConversationFileJobs above, applied to connection_pending_writes
// so finalizeChatTurn can diff-and-stamp new pending writes with this turn's
// assistant message id (see reconcilePendingWritesForAssistantMessage in
// chat-turn/finalize.ts).
async function snapshotConversationPendingWrites({
	userId,
	conversationId,
}: {
	userId: string;
	conversationId: string;
}): Promise<Set<string> | undefined> {
	try {
		const writes = await listPendingWritesForConversation(
			userId,
			conversationId,
		);
		return new Set(writes.map((write) => write.id));
	} catch (error) {
		console.warn(
			"[CHAT_SEND] Failed to snapshot pending writes at send start",
			{
				conversationId,
				error,
			},
		);
		// Fail SAFE: return undefined (not an empty Set) so
		// reconcilePendingWritesForAssistantMessage skips entirely. An empty
		// Set would make every pre-existing pending write in the conversation
		// look "new" and get mis-stamped onto this turn's assistant message.
		// This matches the STREAM path's undefined-on-unknown fallback.
		return undefined;
	}
}

async function resolvePersonalityPrompt(
	personalityProfileId: string | null | undefined,
) {
	if (!personalityProfileId) return undefined;
	const profile = await getPersonalityProfile(personalityProfileId).catch(
		() => null,
	);
	return profile?.promptText || undefined;
}

function buildModelUser(user: {
	id: string;
	displayName: string | null;
	email: string | null;
}) {
	return {
		id: user.id,
		displayName: user.displayName,
		email: user.email,
	};
}

function normalizeModelRunOutput({
	runtimeConfig,
	turn,
	modelRunResultText,
	modelRunResult,
}: {
	runtimeConfig: ReturnType<typeof getConfig>;
	turn: SendTurn;
	modelRunResultText: string;
	modelRunResult: Awaited<ReturnType<typeof runPlainNormalChatSendModel>>;
}) {
	const normalizedAnswer = normalizeAssistantOutputWithSkillControl(
		modelRunResultText,
		{
			skillControlEnabled: runtimeConfig.composerCommandRegistryEnabled,
			structuredOutput: !!modelRunResult.completionTurn,
		},
	);
	const control = modelRunResult.completionTurn?.skillControl;
	const normalizedAssistantOutput = {
		...normalizedAnswer,
		...(control
			? { operations: control.operations, metadata: control.metadata }
			: {}),
	};
	const responseText = normalizedAssistantOutput.visibleText;
	const finalToolCalls = (
		modelRunResult.toolCalls ?? modelRunResult.prefetchedToolCalls
	)?.filter(isEvidenceReadyToolCall);
	const citationGate = applyWebCitationQualityGate({
		assistantResponse: responseText,
		toolCalls: finalToolCalls,
		userMessage: turn.normalizedMessage,
	});
	if (citationGate.appendedNotice) {
		console.warn("[CHAT_SEND] Appended web citation quality notice", {
			conversationId: turn.conversationId,
			status: citationGate.audit?.status,
		});
	}

	return {
		normalizedAssistantOutput,
		responseText,
		citationGate,
		finalToolCalls,
		effectiveModelId: modelRunResult.modelId ?? turn.modelId ?? "model1",
		effectiveModelDisplayName:
			modelRunResult.modelDisplayName ?? turn.modelDisplayName,
	};
}

function isEvidenceReadyToolCall(toolCall: ToolCallEntry): boolean {
	return (
		toolCall.status === "done" &&
		toolCall.metadata?.ok !== false &&
		toolCall.metadata?.evidenceReady !== false
	);
}
