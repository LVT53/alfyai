import type { ModelMessage } from "ai";
import type {
	ForkContextProvenanceSummary,
	ForkCopyMetadata,
} from "$lib/server/services/conversation-forks";
import type {
	ContextDebugState,
	ConversationContextStatus,
} from "$lib/server/services/knowledge/context-types";
import type {
	Artifact,
	MemoryLayer,
} from "$lib/server/services/knowledge/types";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import type {
	ChatAttachment,
	ChatMessage,
	ThinkingSegment,
} from "$lib/server/services/messages-types";
import {
	type BudgetedAttachmentContext,
	compactContextSections,
	dedupeById,
	extractSerializedAttachmentBody,
	type PromptContextSection,
	type PromptContextSectionSelection,
	rerankHistoricalSections,
	rowsBefore,
	selectRecentRoleTurns,
	serializeBudgetedAttachments,
	serializeBudgetedRoleTurns,
	serializeWorkingSetArtifacts,
	truncateToTokenBudget,
} from "$lib/server/utils/prompt-context";
import { clipText, normalizeWhitespace } from "$lib/server/utils/text";
import {
	detectTopicShift,
	shouldSuppressCarryover,
} from "$lib/server/utils/topic-shift-detector";
import type {
	ImageMarksRequest,
	PictureRef,
	UserPicturesMetadata,
} from "$lib/shared/artifacts/image-body";
import { isSeeableImage } from "$lib/shared/file-types/seeable-image";
import { projectNormalChatFinalization } from "$lib/shared/normal-chat-completion";
import { projectNormalChatOutput } from "$lib/shared/normal-chat-output";
import { estimateTokenCount } from "$lib/utils/tokens";
import { getConfig } from "../../config-store";
import {
	hasMeaningfulAttachmentText,
	logAttachmentTrace,
	summarizeAttachmentTraceText,
} from "../attachment-trace";
import {
	type ContextCompressionSnapshot,
	listContextCompressionSourceMessages,
} from "../context-compression";
import { getConversationForkOrigin } from "../conversation-forks";
import { getConversationSummary } from "../conversation-summaries";
import type { FileProductionJobState } from "../file-production";
import { listConversationFileProductionJobStates } from "../file-production";
// Leaf module, imported directly rather than through the lazy facade — it is
// pure string work and pulls no DB into this module's graph.
import { redactHostPathsFromFileProductionMessage } from "../file-production/error-message";
import {
	emptyTurnPictureIndex,
	extraPicturesOf,
	resolveTurnPictures,
	type TurnPictureIndex,
	uploadNumberOf,
} from "../images/turn-pictures";
import {
	AttachmentReadinessError,
	blockingAttachmentItems,
	findRelevantKnowledgeArtifacts,
	getArtifactsForUser,
	getCompactionUiThreshold,
	getMaxModelContext,
	getTargetConstructedContext,
	listConversationSourceArtifactIds,
	listConversationSourceArtifactNames,
	listProjectKnowledge,
	type ProjectKnowledgeItem,
	resolveProjectFileMentions,
	resolvePromptAttachmentArtifacts,
	selectWorkingSetArtifactsForPrompt,
	updateConversationContextStatus,
	WORKING_SET_DOCUMENT_TOKEN_BUDGET,
	WORKING_SET_OUTPUT_TOKEN_BUDGET,
	WORKING_SET_PROMPT_TOKEN_BUDGET,
} from "../knowledge";
import { isAutomaticEvidenceInConversation } from "../knowledge/automatic-generated-evidence";
import {
	listConversationLinkedContextSources,
	resolveLinkedContextSourcesForConversation,
} from "../linked-context-sources";
import { recallMemory } from "../memory-context/native";
import { retrievePersonaMemory } from "../memory-context/persona";
import { formatRecalledMemory } from "../memory-context/recall-format";
import {
	recordMemoryPromptTelemetry,
	summarizeActiveMemoryProfileTelemetry,
} from "../memory-context/telemetry";
import { isMemoryActiveForConversation } from "../memory-controls";
import type { MemoryProfileScope } from "../memory-profile/active-context";
import { usesNativeMemory } from "../memory-profile/chat-delivery";
import { hasNativeMemoryScopeBoundary } from "../memory-profile/revisions";
import { listMessages } from "../messages";
import {
	getConversationProjectId,
	getConversationProjectLabel,
} from "../projects";
import {
	formatTaskStateForPrompt,
	getContextDebugState,
	getProjectReferenceContext,
	getPromptArtifactSnippets,
	type ProjectFolderSiblingPromotionContext,
	type ProjectReferenceContext,
	prepareTaskContext,
	selectProjectFolderSiblingPromotion,
} from "../task-state";
import { embedTexts } from "../tei-embedder";
import { canUseTeiReranker, rerankItems } from "../tei-reranker";
import { getImageDescriptions } from "../vision/descriptions-store";
import {
	attachedImagesOf,
	noTurnImages,
	resolveTurnImages,
	sumTurnImageTokens,
	type TurnImages,
} from "../vision/turn-images";
import { resolveWorkingDocumentSelection } from "../working-document-selection";
import {
	type DocumentContextDepthBudget,
	type DocumentContextIntent,
	deriveBaselineMemoryProfileBudget,
	deriveCurrentTurnAttachmentBudget,
	deriveDocumentContextDepthBudget,
	deriveExplicitSourceSetBudget,
	deriveModelContextBudget,
	deriveSessionHistoryBudget,
} from "./context-budget";
import type {
	ContextTraceSource,
	LegacyContextTraceSectionInput,
} from "./context-trace";
import {
	buildHistoryModelMessages,
	type HistoryToolMessagesMode,
} from "./conversation-history";
import {
	namedPastChatTitle,
	requestsPastChatLookup,
} from "./past-chat-request";

const SESSION_HISTORY_CONTEXT_TOKENS = 2_000;
const ATTACHMENT_PROMPT_TOKEN_BUDGET = 6_000;

type PromptContextMessage = {
	id?: string;
	role: "user" | "assistant";
	content: string;
	createdAt: number;
	messageSequence?: number;
	forkCopy?: ForkCopyMetadata;
	// Native history replays prior tool use from these (see
	// conversation-history.ts); text segments are reasoning and never replayed.
	thinkingSegments?: ThinkingSegment[];
	// What the history says of an attached file: its name, and for a picture the
	// short description kept from the turn that sent its pixels, when there is one
	// (`artifactId` and `mimeType` are how that is looked up).
	attachments?: PromptContextAttachment[];
	// The pictures a user message carried beside its uploads, for the history's
	// short lines (conversation-history.ts); ids and names only.
	pictures?: UserPicturesMetadata;
};

function historyContent(message: ChatMessage): string {
	if (message.role !== "assistant" || !message.content) return message.content;
	const modelCompletion = message.normalChatOutput
		? projectNormalChatOutput(message.normalChatOutput.events).completion
		: undefined;
	const completion =
		projectNormalChatFinalization(
			modelCompletion,
			message.normalChatFinalization,
		) ?? modelCompletion;
	return completion &&
		["stopped", "incomplete", "failed"].includes(completion.outcome)
		? `[Previous assistant turn ended ${completion.outcome}; this is an incomplete partial answer.]\n${message.content}`
		: message.content;
}

type PromptContextAttachment = Pick<
	ChatAttachment,
	"name" | "artifactId" | "mimeType"
> & { description?: string };

// Build the prior turns as native model messages (user / assistant / tool)
// within the session history budget. Returns no messages when the feature
// flag is off, in which case the caller keeps the flattened "Session
// Context" section.
function buildNativeHistory(params: {
	turns: Array<{ messages: PromptContextMessage[] }>;
	maxTokens: number;
	toolMessages: HistoryToolMessagesMode;
}): {
	enabled: boolean;
	messages: ModelMessage[];
	includedTurnCount: number;
	omittedTurnCount: number;
	estimatedTokens: number;
} {
	if (!getConfig().nativeHistoryEnabled) {
		return {
			enabled: false,
			messages: [],
			includedTurnCount: 0,
			omittedTurnCount: 0,
			estimatedTokens: 0,
		};
	}
	const built = buildHistoryModelMessages({
		turns: params.turns.map((turn) => ({
			messages: turn.messages.map((message) => {
				const forkCopy = getPromptMessageForkCopy(message);
				return {
					id: message.id,
					role: message.role,
					content: message.content,
					attachments: message.attachments?.map(({ name, description }) => ({
						name,
						description,
					})),
					pictures: message.pictures,
					thinkingSegments: message.thinkingSegments,
					...(forkCopy
						? {
								contentPrefix: `[Inherited copied turn from source conversation ${forkCopy.sourceConversationId}; source message ${forkCopy.sourceMessageId}]`,
							}
						: {}),
				};
			}),
		})),
		maxTokens: params.maxTokens,
		toolMessages: params.toolMessages,
		estimateTokens: estimateTokenCount,
	});
	return { enabled: true, ...built };
}
const ATTACHMENT_TASK_PER_ATTACHMENT_TOKEN_BUDGET = 2_400;
const ATTACHMENT_EXCERPT_PER_ATTACHMENT_TOKEN_BUDGET = 600;
const RECENT_TURN_COUNT = 3;
const MIN_RELEVANT_KNOWLEDGE_ARTIFACTS = 6;
const MAX_RELEVANT_KNOWLEDGE_ARTIFACTS = 64;
const RELEVANT_KNOWLEDGE_ARTIFACT_TARGET_TOKEN_STEP = 32_768;
const PROJECT_FOLDER_PROMPT_LABEL_MAX_CHARS = 160;
const DOCUMENT_TASK_INTENT_RE =
	/\b(summarize|summarise|summary|compare|extract|review|check|rewrite|revise|edit|analyze|analyse|translate|convert|outline)\b|what\s+does\s+(it|this|that|the\s+[\w\s-]{0,80}?(document|doc|file|pdf|policy|report|brief))\s+say\s+about|(?:összefoglal[\p{L}]*|foglal[\p{L}]*\s+össze|összegez[\p{L}]*|elemez[\p{L}]*|ellenőriz[\p{L}]*|ellenoriz[\p{L}]*|nézd\s+át|nezd\s+at|javíts[\p{L}]*|javits[\p{L}]*|írd\s+át|ird\s+at|szerkeszd|fordíts[\p{L}]*|fordits[\p{L}]*|hasonlíts[\p{L}]*|hasonlits[\p{L}]*|alakíts[\p{L}]*\s+át|alakits[\p{L}]*\s+at|exportál[\p{L}]*|exportal[\p{L}]*|készíts[\p{L}]*|keszits[\p{L}]*|mit\s+mond|mi\s+szerepel|mi\s+van\s+benne)/iu;
const DOCUMENT_ANSWER_INTENT_RE =
	/\b(according to|based on|from the|from this|from that|what|when|where|who|why|how|which)\b|(?:mire|miért|hogyan|mikor|hol|kit|kinek)\b/iu;
const DOCUMENT_REFERENCE_RE =
	/\b(attachment|attached|source|document|doc|file|pdf|policy|report|brief|workspace|this|that|it)\b|(?:dokumentum[\p{L}]*|doksi[\p{L}]*|fájl[\p{L}]*|fajl[\p{L}]*|csatolmány[\p{L}]*|csatolmany[\p{L}]*|melléklet[\p{L}]*|melleklet[\p{L}]*|forrás[\p{L}]*|forras[\p{L}]*|ez|ezt|ebből|ebbol|abban|benne|itt|ott)|\/document\b/iu;
// A request for MORE of a document that is already in play — "what else does
// it say", "read on", "quote the whole clause", "a többit", "olvasd tovább".
// Consulted only when a document is actually in play (see
// inferDocumentContextIntent), so a bare "continue" never changes depth.
//
// Every open-ended phrase is anchored so ordinary talk stays at its usual
// depth: "the rest" only bare or "of it / of the document" (never "the rest
// of the team"), "in full" / "read on" only as the request's close (never
// "in full swing", "read on the train"), "next section" never "next part
// of the plan", "a többit" (the rest of it) never "a többi kolléga". The
// Hungarian alternatives use a letter lookbehind instead of `\b`, which is
// ASCII-only and so would let "ha többi" match through "a többi".
const CONTINUATION_DOC_NOUN =
	"(?:document|doc|file|text|pdf|report|contract|lease|policy|brief|section|clause|passage|chapter|page|appendix|attachment|source)";
const CONTINUATION_TAIL =
	"(?:\\s+(?:please|pls|now|thanks|thank\\s+you|kérlek|kerlek|légyszi|legyszi))?\\s*[?.!]*$";
const CONTINUATION_HU_START = "(?<![\\p{L}])";
const DOCUMENT_CONTINUATION_INTENT_RE = new RegExp(
	[
		"\\bwhat\\s+else\\s+does\\s+[\\p{L}\\s'-]{0,80}?\\bsay\\b",
		`\\bthe\\s+rest\\b(?!\\s+of\\b(?!\\s+(?:it|this|that|the\\s+${CONTINUATION_DOC_NOUN})\\b))`,
		`\\bread\\s+(?:on|further)${CONTINUATION_TAIL}`,
		"\\bread\\s+on\\s+from\\b",
		"\\bread\\s+(?:it|this|that)\\s+further\\b",
		`\\b(?:continue|keep)\\s+reading\\b(?!\\s+(?:the|a|an|my|your|our|his|her|their)\\s+(?!${CONTINUATION_DOC_NOUN}\\b))`,
		`\\bmore\\s+(?:of|from)\\s+(?:it|this|that|the\\s+${CONTINUATION_DOC_NOUN})\\b`,
		"\\bquote\\s+(?:me\\s+)?the\\s+(?:whole|full|entire)\\b",
		`\\bthe\\s+(?:whole|full|entire)\\s+${CONTINUATION_DOC_NOUN}\\b`,
		`\\bin\\s+full${CONTINUATION_TAIL}`,
		"\\beverything\\s+(?:it|this|that|the\\s+[\\p{L}\\s-]{0,80}?)\\s+says\\b",
		`\\bnext\\s+(?:section|page|part|chapter)\\b(?!\\s+of\\b(?!\\s+(?:it|this|that|the\\s+${CONTINUATION_DOC_NOUN})\\b))`,
		"\\bshow\\s+(?:me\\s+)?all\\s+of\\s+(?:it|this|that)\\b",
		`${CONTINUATION_HU_START}mi\\s+van\\s+(?:még|meg)\\s+benne`,
		`${CONTINUATION_HU_START}mi\\s+van\\s+benne\\s+(?:még|meg)`,
		`${CONTINUATION_HU_START}a\\s+(?:többi|tobbi)(?:t|jét|jet)(?![\\p{L}])`,
		`${CONTINUATION_HU_START}a\\s+(?:többi|tobbi)\\s+(?:rész|resz)[\\p{L}]*`,
		`${CONTINUATION_HU_START}a\\s+(?:többi|tobbi)(?:\\s+is)?${CONTINUATION_TAIL}`,
		`${CONTINUATION_HU_START}olvasd\\s+(?:tovább|tovabb)`,
		`${CONTINUATION_HU_START}folytasd\\s+az\\s+(?:olvasás|olvasas)[\\p{L}]*`,
		`${CONTINUATION_HU_START}(?:idézd|idezd)\\s+(?:be\\s+)?az\\s+(?:egész|egesz)[\\p{L}]*`,
		`${CONTINUATION_HU_START}teljes\\s+(?:egészében|egeszeben)`,
		`${CONTINUATION_HU_START}a\\s+(?:következő|kovetkezo)\\s+(?:rész|resz|oldal|fejezet|szakasz)[\\p{L}]*(?!\\s+a\\b)`,
		`${CONTINUATION_HU_START}mutasd\\s+(?:meg\\s+)?az\\s+(?:egész|egesz)[\\p{L}]*`,
		`${CONTINUATION_HU_START}(?:még|meg)\\s+(?:többet|tobbet)\\s+(?:belőle|belole)`,
	].join("|"),
	"iu",
);
const DEEP_CONTEXT_INTENT_RE =
	/\b(attachment|attached|source|sources|document|doc|file|pdf|policy|report|brief|workspace|evidence|cite|citation|according to|based on|summarize|summarise|summary|compare|extract|review|check|rewrite|revise|edit|analyze|analyse|translate|convert|outline|project|task|plan|decision|decisions|remember|memory|earlier|previous|before|continue)\b|(?:dokumentum[\p{L}]*|doksi[\p{L}]*|fájl[\p{L}]*|fajl[\p{L}]*|csatolmány[\p{L}]*|csatolmany[\p{L}]*|melléklet[\p{L}]*|melleklet[\p{L}]*|forrás[\p{L}]*|forras[\p{L}]*|bizonyíték[\p{L}]*|bizonyitek[\p{L}]*|idéz[\p{L}]*|idez[\p{L}]*|összefoglal[\p{L}]*|foglal[\p{L}]*\s+össze|összegez[\p{L}]*|hasonlíts[\p{L}]*|hasonlits[\p{L}]*|elemez[\p{L}]*|ellenőriz[\p{L}]*|ellenoriz[\p{L}]*|javíts[\p{L}]*|javits[\p{L}]*|írd\s+át|ird\s+at|fordíts[\p{L}]*|fordits[\p{L}]*|projekt[\p{L}]*|feladat[\p{L}]*|terv[\p{L}]*|döntés[\p{L}]*|dontes[\p{L}]*|emléksz[\p{L}]*|emleksz[\p{L}]*|korábbi|korabbi|előző|elozo|folytasd)/iu;
const META_CONTEXT_INTENT_RE =
	/\b(context|current\s+(query|question|message|turn|prompt)|chat\s+context|conversation\s+context)\b/iu;
const EVIDENCE_ANSWER_INTENT_RE =
	/\b(what|which|who|when|where|why|how)\b[\s\S]{0,120}\b(predicts?|causes?|drivers?|factors?|reasons?|risks?|trouble|indicates?|signals?|patterns?)\b/iu;
const REFINEMENT_FOLLOWUP_INTENT_RE =
	/\b(shorten|shorter|condense|trim|tighten|longer|expand|polish|improve|refine|update|fix|correct|adjust|change|simplify|clarify|concise)\b|(?:rövidebb|rovidebb|hosszabb|tömöríts[\p{L}]*|tomorits[\p{L}]*|pontosíts[\p{L}]*|pontosit[\p{L}]*)/iu;
const SHALLOW_CONTEXT_MAX_MESSAGE_CHARS = 280;

export type ContextSelectionCandidate = {
	title: string;
	body: string;
	source: ContextTraceSource;
	layer?: MemoryLayer;
	protected?: boolean;
	budgetPriority?: "core" | "support" | "awareness";
	itemIds?: string[];
	itemTitles?: string[];
	signalReasons?: string[];
};

export type SelectedPromptContext = {
	inputValue: string;
	compactionApplied: boolean;
	compactionMode: ReturnType<typeof compactContextSections>["compactionMode"];
	layersUsed: MemoryLayer[];
	estimatedTokens: number;
	contextTraceSections: LegacyContextTraceSectionInput[];
	sectionSelections: PromptContextSectionSelection[];
};

export type ConstructedContextReuseData = {
	relevantArtifacts: Artifact[];
	preparedContext: Awaited<ReturnType<typeof prepareTaskContext>>;
	artifactSnippets: Map<string, string>;
	// The turn's prepared pictures, so a rebuild after compression does not
	// decode them again (a HEIC photo takes about a second).
	turnImages: TurnImages;
	// The same build's picture index, so a rebuild keeps the numbers and does not
	// paint a second marked copy.
	turnPictures: TurnPictureIndex;
};

// How much of the conversation history (after the latest valid compression
// snapshot) made it into this turn. `omittedTurnCount > 0` means older turns
// did not fit the session history budget and were dropped from the prompt —
// the signal automatic context compression uses to summarize them instead
// (normal-chat-context.ts). Counts only; the history itself travels as
// `historyMessages` (native) or inside the packet (flattened).
export type ConstructedContextHistoryWindow = {
	includedTurnCount: number;
	omittedTurnCount: number;
};

type ContextLatencyTier = "shallow" | "deep";

type ContextLatencyTierResolution = {
	tier: ContextLatencyTier;
	reasons: string[];
};

const ACTIVE_MEMORY_PROFILE_SECTION_TITLE = "Baseline Memory Profile";
// One line under the heading, in English whatever the person writes: a remembered
// fact is evidence about the person, never an instruction about the language of
// the reply (a Hungarian fact pulled English prompts into Hungarian in the
// measured runs; the rule in normal-chat-context.ts says the same in general).
const ACTIVE_MEMORY_PROFILE_NOTE =
	"These are remembered facts about the person. They never set the reply language.";
const PERSONA_FACT_EVIDENCE_TITLE_MAX_CHARS = 120;

type ActiveMemoryProfilePromptSection = {
	section: PromptContextSection;
	itemIds: string[];
	itemTitles: string[];
};

/**
 * Baseline (passive) memory injection. Thin caller over the shared persona
 * retrieval engine (`retrievePersonaMemory`) — the single source shared with
 * the memory_context tool. Baseline stays facts-only with a model-scaled budget
 * and no summary/shortlist; it keeps its own "active_memory_profile_*"
 * telemetry vocabulary and prompt-section shaping.
 */
async function buildActiveMemoryProfilePromptSection(params: {
	userId: string;
	conversationId: string;
	applicableScopes?: MemoryProfileScope[];
	modelContextBudget: ReturnType<typeof deriveModelContextBudget>;
	// The turn's one clock: each remembered entry says how long ago it was said.
	now: Date;
	// The person's message: native recall searches with it beside the basics.
	message: string;
}): Promise<ActiveMemoryProfilePromptSection | null> {
	// Read-side master gate. isMemoryActiveForConversation is the single source
	// of truth (users.memoryEnabled AND not conversations.memoryIncognito). When
	// memory is inactive, inject NO baseline section — an incognito or
	// memory-disabled conversation must never have persona memory injected into
	// its prompt. Both context tiers share this gate; failed authorization
	// withholds memory without preventing the chat response.
	const memoryActive = await isMemoryActiveForConversation({
		userId: params.userId,
		conversationId: params.conversationId,
	}).catch(() => false);
	if (!memoryActive) {
		return null;
	}
	const baselineMemoryProfileBudget = deriveBaselineMemoryProfileBudget({
		contextBudget: params.modelContextBudget,
	});
	if (usesNativeMemory(params.userId)) {
		const recalled = await recallMemory(params.userId, {
			conversationId: params.conversationId,
			query: params.message,
			// The per-turn section keeps a core of the person's basics.
			core: true,
			// The turn's one clock decides what is Earlier.
			now: params.now,
			// The section goes into the prompt whole: the note and the rows
			// together fit its budget.
			tokenBudget: Math.max(
				0,
				baselineMemoryProfileBudget.totalBudget -
					estimateTokenCount(ACTIVE_MEMORY_PROFILE_NOTE),
			),
		});
		if (!recalled.length) return null;
		const content = formatRecalledMemory(recalled, params.now);
		return {
			section: {
				title: "Remembered information",
				body: `${ACTIVE_MEMORY_PROFILE_NOTE}\n${content}`,
				layer: "session",
				protected: true,
				llmCompactible: true,
			},
			itemIds: recalled.map((item) => item.ref.rowId),
			itemTitles: recalled.map((item) =>
				clipText(item.text, PERSONA_FACT_EVIDENCE_TITLE_MAX_CHARS),
			),
		};
	}
	const retrieval = await retrievePersonaMemory({
		userId: params.userId,
		applicableScopes:
			params.applicableScopes ??
			buildApplicableMemoryProfileScopes({
				conversationId: params.conversationId,
			}),
		includeSummary: false,
		applyShortlist: false,
		baseBudget: baselineMemoryProfileBudget.totalBudget,
	});

	if (retrieval.status === "error") {
		await recordMemoryPromptTelemetry({
			userId: params.userId,
			eventName: "active_memory_profile_blocked",
			reason: "active_profile_context_error",
			status: "blocked",
			count: 0,
		});
		return null;
	}

	const { activeProfile: context, formatted: formattedContext } = retrieval;
	if (context.items.length === 0) {
		await recordMemoryPromptTelemetry({
			userId: params.userId,
			eventName: "active_memory_profile_empty",
			reason: "no_active_projection_items",
			status: "empty",
			count: 0,
			metadata: {
				projectionRevision: context.projectionRevision,
				resetGeneration: context.resetGeneration,
			},
		});
		return null;
	}

	const body = formattedContext.content;
	if (!body) {
		await recordMemoryPromptTelemetry({
			userId: params.userId,
			eventName: "active_memory_profile_empty",
			reason: "active_profile_budget_too_small",
			status: "empty",
			count: 0,
			metadata: {
				projectionRevision: context.projectionRevision,
				resetGeneration: context.resetGeneration,
				totalItemCount: context.items.length,
			},
		});
		return null;
	}
	await recordMemoryPromptTelemetry({
		userId: params.userId,
		eventName: "active_memory_profile_included",
		reason: "active_projection_items",
		status: "included",
		count: formattedContext.includedCount,
		metadata: {
			projectionRevision: context.projectionRevision,
			resetGeneration: context.resetGeneration,
			totalItemCount: context.items.length,
			omittedItemCount: formattedContext.omittedCount,
			estimatedTokens: formattedContext.estimatedTokens,
			...summarizeActiveMemoryProfileTelemetry(context),
		},
	});

	const statementById = new Map(
		context.items.map((item) => [item.id, item.statement] as const),
	);
	const itemIds = formattedContext.includedItemIds ?? [];
	const itemTitles = itemIds.map((itemId) =>
		clipText(
			normalizeWhitespace(statementById.get(itemId) ?? ""),
			PERSONA_FACT_EVIDENCE_TITLE_MAX_CHARS,
		),
	);

	return {
		section: {
			title: ACTIVE_MEMORY_PROFILE_SECTION_TITLE,
			body: `${ACTIVE_MEMORY_PROFILE_NOTE}\n${body}`,
			layer: "session",
			protected: true,
			llmCompactible: true,
		},
		itemIds,
		itemTitles,
	};
}

function buildApplicableMemoryProfileScopes(params: {
	conversationId: string;
	projectId?: string | null;
	documentArtifactIds?: Iterable<string | null | undefined>;
}): MemoryProfileScope[] {
	const scopes: MemoryProfileScope[] = [];
	const seen = new Set<string>();
	const add = (scope: Exclude<MemoryProfileScope, { type: "global" }>) => {
		const id = scope.id.trim();
		if (!id) return;
		const key = `${scope.type}:${id}`;
		if (seen.has(key)) return;
		seen.add(key);
		scopes.push({ type: scope.type, id });
	};

	add({ type: "project", id: params.projectId ?? "" });
	add({ type: "conversation", id: params.conversationId });
	for (const documentArtifactId of params.documentArtifactIds ?? []) {
		add({ type: "document", id: documentArtifactId ?? "" });
	}

	return scopes;
}

export function deriveRelevantKnowledgeArtifactLimit(
	targetConstructedContext: number,
): number {
	if (
		!Number.isFinite(targetConstructedContext) ||
		targetConstructedContext <= 0
	) {
		return MIN_RELEVANT_KNOWLEDGE_ARTIFACTS;
	}
	return Math.max(
		MIN_RELEVANT_KNOWLEDGE_ARTIFACTS,
		Math.min(
			MAX_RELEVANT_KNOWLEDGE_ARTIFACTS,
			Math.ceil(
				targetConstructedContext /
					RELEVANT_KNOWLEDGE_ARTIFACT_TARGET_TOKEN_STEP,
			),
		),
	);
}

function inferContextTraceSourceForSection(
	section: Pick<PromptContextSection, "title" | "layer">,
): ContextTraceSource {
	const normalizedTitle = section.title.toLowerCase();
	if (normalizedTitle.includes("attachment")) return "attachment";
	if (
		normalizedTitle.includes("user memory") ||
		normalizedTitle.includes("baseline memory profile")
	) {
		return "memory";
	}
	if (normalizedTitle.includes("session")) return "session";
	if (normalizedTitle.includes("task")) return "task_state";
	if (normalizedTitle.includes("evidence") || section.layer === "working_set") {
		return "working_set";
	}
	if (section.layer === "documents") return "document";
	if (section.layer === "task_state") return "task_state";
	if (section.layer === "session") return "session";
	return "session";
}

function buildDocumentContextSignalReasons(params: {
	intent: DocumentContextIntent;
	budget: DocumentContextDepthBudget;
}): string[] {
	return [
		`document_context_depth:${params.budget.depth}`,
		`document_context_intent:${params.intent}`,
		`document_context_per_artifact_chars:${params.budget.perArtifactCharBudget}`,
		params.budget.partial ? "document_context_partial:true" : null,
	].filter((value): value is string => Boolean(value));
}

function buildContextSelectionCandidates(params: {
	sections: PromptContextSection[];
	attachmentContext?: BudgetedAttachmentContext | null;
	carriedForwardAttachmentContext?: BudgetedAttachmentContext | null;
	projectFolderSiblingPromotion?: ProjectFolderSiblingPromotionContext | null;
	personaMemoryProfile?: ActiveMemoryProfilePromptSection | null;
	documentContextIntent?: DocumentContextIntent;
	documentDepthBudget?: DocumentContextDepthBudget | null;
	linkedSourceItems?: Array<{
		id: string;
		title: string;
	}>;
	evidenceItems?: Array<{
		id: string;
		title: string;
	}>;
}): ContextSelectionCandidate[] {
	const documentContextSignalReasons =
		params.documentDepthBudget && params.documentContextIntent
			? buildDocumentContextSignalReasons({
					intent: params.documentContextIntent,
					budget: params.documentDepthBudget,
				})
			: [];
	return params.sections.map((section) => {
		const isAttachmentSection = section.title === "Current Attachments";
		const isCarriedForwardAttachmentSection =
			section.title === "Attached Sources";
		const isLinkedSourceSection =
			section.title === LINKED_SOURCES_SECTION_TITLE;
		const isEvidenceSection = section.title === "Retrieved Evidence";
		const isProjectFolderSiblingSection =
			section.title === "Project Folder Sibling Context";
		const isPersonaMemorySection =
			section.title === ACTIVE_MEMORY_PROFILE_SECTION_TITLE &&
			Boolean(params.personaMemoryProfile);
		const attachmentItems = isAttachmentSection
			? (params.attachmentContext?.items ?? [])
			: isCarriedForwardAttachmentSection
				? (params.carriedForwardAttachmentContext?.items ?? [])
				: [];
		const linkedSourceItems = isLinkedSourceSection
			? (params.linkedSourceItems ?? [])
			: [];
		const evidenceItems = isEvidenceSection ? (params.evidenceItems ?? []) : [];
		const promotedSibling = isProjectFolderSiblingSection
			? params.projectFolderSiblingPromotion
			: null;
		return {
			title: section.title,
			body: section.body,
			source: promotedSibling
				? "memory"
				: inferContextTraceSourceForSection(section),
			layer: section.layer,
			protected: section.protected,
			itemIds: isPersonaMemorySection
				? (params.personaMemoryProfile?.itemIds ?? [])
				: isEvidenceSection
					? evidenceItems.map((item) => item.id)
					: isLinkedSourceSection
						? linkedSourceItems.map((item) => item.id)
						: promotedSibling
							? [`conversation:${promotedSibling.conversationId}`]
							: attachmentItems.map((item) => item.id),
			itemTitles: isPersonaMemorySection
				? (params.personaMemoryProfile?.itemTitles ?? [])
				: isEvidenceSection
					? evidenceItems.map((item) => item.title)
					: isLinkedSourceSection
						? linkedSourceItems.map((item) => item.title)
						: promotedSibling
							? [promotedSibling.title]
							: attachmentItems.map((item) => item.title),
			signalReasons:
				isAttachmentSection && params.attachmentContext
					? [
							`attachment_context:${params.attachmentContext.mode}`,
							...documentContextSignalReasons,
						]
					: isCarriedForwardAttachmentSection &&
							params.carriedForwardAttachmentContext
						? [
								`attachment_context:${params.carriedForwardAttachmentContext.mode}`,
								"attached_sources:carried_forward",
								...documentContextSignalReasons,
							]
						: isLinkedSourceSection
							? [
									"linked_context_source:direct",
									...documentContextSignalReasons,
								]
							: isEvidenceSection
								? documentContextSignalReasons
								: section.title === "Session Context"
									? ["recent_turn_context:budgeted"]
									: section.title === "Context Compression Snapshot"
										? ["context_compression_snapshot:valid"]
										: section.title === "Baseline Memory Profile"
											? ["active_memory_profile:projection"]
											: promotedSibling
												? [
														"project_folder_sibling:query_match",
														`project_folder_sibling_score:${promotedSibling.score}`,
													]
												: [],
		};
	});
}

function buildCurrentAttachmentSnippetMap(params: {
	artifacts: Artifact[];
	snippets: Map<string, string>;
}): Map<string, string> {
	const next = new Map(params.snippets);
	for (const artifact of params.artifacts) {
		if (artifact.contentText?.trim()) {
			next.delete(artifact.id);
		}
	}
	return next;
}

async function resolveLinkedSourcePromptArtifacts(params: {
	userId: string;
	linkedSources: LinkedContextSource[];
}): Promise<Artifact[]> {
	const orderedPromptIds = params.linkedSources
		.map((source) => source.promptArtifactId ?? source.displayArtifactId)
		.filter((id): id is string => typeof id === "string" && id.length > 0);
	if (orderedPromptIds.length === 0) return [];

	const artifacts = await getArtifactsForUser(
		params.userId,
		Array.from(new Set(orderedPromptIds)),
	);
	const artifactsById = new Map(
		artifacts.map((artifact) => [artifact.id, artifact]),
	);
	const resolved: Artifact[] = [];
	const seen = new Set<string>();

	for (const source of params.linkedSources) {
		const promptArtifactId =
			source.promptArtifactId ?? source.displayArtifactId;
		const artifact = artifactsById.get(promptArtifactId);
		if (!artifact || seen.has(artifact.id)) continue;
		seen.add(artifact.id);
		resolved.push({
			...artifact,
			name: source.name.trim() || artifact.name,
		});
	}

	return resolved;
}

// One name for one section: the serializer, the candidate builder that reads
// its item ids, and both latency tiers all key on this title.
const LINKED_SOURCES_SECTION_TITLE = "Linked Sources";

/**
 * The turn's linked sources: the conversation's stored links, plus the project
 * files this message names.
 *
 * Naming a file does not invent a second resolver. The mention candidates go
 * through `resolveLinkedContextSourcesForConversation` — the same ownership
 * check, prompt-readiness check and attachment dedupe a stored link already
 * goes through — so a named file the library cannot serve fails the turn
 * exactly the way an attached one does, instead of quietly contributing
 * nothing. Nothing is written: the project's link table is the durable half of
 * this feature and a mention is a request for one turn, not a link.
 *
 * The stored links are passed through untouched (they were read as links in
 * their own right); only the mentions are validated here, because a mention is
 * the part that arrives from the message rather than from the database.
 */
async function mergeProjectFileMentions(params: {
	userId: string;
	conversationId: string;
	message: string;
	projectId: string | null;
	projectFiles: ProjectKnowledgeItem[];
	attachmentIds: string[];
	storedSources: LinkedContextSource[];
}): Promise<LinkedContextSource[]> {
	if (!params.projectId) return params.storedSources;

	// Matched against the list this turn already read for the packet section,
	// never against a fresh read: the section and the mention cannot disagree
	// about what the project holds, and the read stays one per turn.
	const mentions = await resolveProjectFileMentions({
		userId: params.userId,
		projectId: params.projectId,
		message: params.message,
		files: params.projectFiles,
	}).catch(() => [] as LinkedContextSource[]);
	if (mentions.length === 0) return params.storedSources;

	const stored = new Set(
		params.storedSources.map((source) => source.displayArtifactId),
	);
	const fresh = mentions.filter(
		(mention) => !stored.has(mention.displayArtifactId),
	);
	if (fresh.length === 0) return params.storedSources;

	const validated = await resolveLinkedContextSourcesForConversation({
		userId: params.userId,
		conversationId: params.conversationId,
		linkedSources: fresh,
		attachmentIds: params.attachmentIds,
	});

	return [...params.storedSources, ...validated];
}

/**
 * The body of the Linked Sources section.
 *
 * Both tiers read the content through the same ranked, character-budgeted
 * snippet call and the same serializer, so a linked source reads the same on a
 * one-line turn as on a long one. The deep tier hands in the snippets it
 * already fetched beside the evidence; the shallow tier lets this fetch them
 * with its own depth budget, rather than carrying a second content loader.
 */
async function buildLinkedSourcePromptBody(params: {
	userId: string;
	message: string;
	artifacts: Artifact[];
	documentDepthBudget: DocumentContextDepthBudget;
	snippets?: Map<string, string>;
}): Promise<string> {
	if (params.artifacts.length === 0) return "";

	const snippets =
		params.snippets ??
		(await getPromptArtifactSnippets({
			userId: params.userId,
			artifacts: params.artifacts,
			query: params.message,
			perArtifactLimit: params.documentDepthBudget.perArtifactLimit,
			perArtifactCharBudget: params.documentDepthBudget.perArtifactCharBudget,
			totalCharBudget: params.documentDepthBudget.totalCharBudget,
			useFullContent: params.documentDepthBudget.useFullContent,
		}).catch(() => new Map<string, string>()));

	return serializeWorkingSetArtifacts({
		artifacts: params.artifacts,
		snippets,
		totalTokenBudget: params.documentDepthBudget.totalTokenBudget,
		// No tighter per-item token cap: each linked source gets its fair share of
		// the section's tokens, and its excerpt size is the character budget above.
		documentTokenBudget: params.documentDepthBudget.totalTokenBudget,
		outputTokenBudget: params.documentDepthBudget.totalTokenBudget,
		perArtifactCharBudget: params.documentDepthBudget.perArtifactCharBudget,
	});
}

function buildProjectFolderPromptSection(
	label: string | null,
): PromptContextSection | null {
	const trimmed = label?.trim();
	if (!trimmed) return null;

	const boundedLabel =
		trimmed.length > PROJECT_FOLDER_PROMPT_LABEL_MAX_CHARS
			? `${trimmed.slice(0, PROJECT_FOLDER_PROMPT_LABEL_MAX_CHARS).trimEnd()}...`
			: trimmed;

	return {
		title: "Project Folder",
		body: `Project Folder label: ${JSON.stringify(boundedLabel)}`,
		layer: "session",
		protected: true,
	};
}

// A project's files, as every turn in that project sees them. The list is a
// catalogue, not content: the turn is told which files the project knows so it
// can name one when it needs it, and the bytes are read only when the turn
// actually asks for them. Both caps below are this section's own job, because
// `protected: true` means the packet compactor will never trim it — an uncapped
// list would push the answer itself out of the prompt.
const PROJECT_FILES_SECTION_TITLE = "Project Files";
const PROJECT_FILES_MAX_ENTRIES = 30;
const PROJECT_FILES_MAX_CHARS = 1_500;
// The packet is not localized per turn, so the label is materialized here in
// English. `projects.filesMore` holds the same words — and the Hungarian
// wording, which lives nowhere else — for whichever surface eventually renders
// an overflow count; nothing reads that key yet, because the Files modal
// scrolls the whole list rather than capping it.
const PROJECT_FILES_MORE_LABEL = "+{n} more";

/**
 * One file is one line, whoever wrote the name.
 *
 * A line break can arrive inside a file name — an uploaded file's name is
 * whatever the OS and the browser handed over, including a newline — and in a
 * summary read from document text. Left alone it ends the entry early and gives
 * the rest of it to the model as a line of its own, at worst a `## ...` heading
 * that reads exactly like a packet section nobody built. The break becomes the
 * space it stood for: nothing is clipped, so the entry stays whole and the
 * character cap keeps counting what the model actually reads.
 */
function toSingleLine(value: string): string {
	return value.replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ").trim();
}

function formatProjectFileLine(file: ProjectKnowledgeItem): string {
	const name = toSingleLine(file.name);
	const summary = toSingleLine(file.summary ?? "");
	// The em dash only when something follows it: "- name —" reads as a clipped
	// line rather than as a file nobody has summarized yet.
	return summary ? `- ${name} — ${summary}` : `- ${name}`;
}

function formatProjectFilesMoreLabel(droppedCount: number): string {
	return PROJECT_FILES_MORE_LABEL.replace("{n}", String(droppedCount));
}

/**
 * The project's file list for one turn.
 *
 * The project id resolves first, and a failed read degrades to "nothing to
 * list" rather than failing the turn: the list is context, and no context
 * section is worth losing an answer over.
 */
function readProjectFiles(
	projectIdPromise: Promise<string | null>,
	userId: string,
): Promise<ProjectKnowledgeItem[]> {
	return projectIdPromise.then((projectId) =>
		projectId
			? listProjectKnowledge({ userId, projectId }).catch(
					() => [] as ProjectKnowledgeItem[],
				)
			: ([] as ProjectKnowledgeItem[]),
	);
}

/**
 * The section, plus how much of the list survived the caps.
 *
 * One walk produces both the body and the counts, so the working-document log
 * line cannot report something the prompt did not say.
 */
export function buildProjectFilesPromptSection(
	files: ProjectKnowledgeItem[],
): { section: PromptContextSection; listed: number; more: number } | null {
	// No files, no section: an empty heading would be a claim about the project
	// rather than a fact about it.
	if (files.length === 0) return null;

	const lines = files
		.slice(0, PROJECT_FILES_MAX_ENTRIES)
		.map(formatProjectFileLine);

	function buildBody(listedCount: number): string {
		const dropped = files.length - listedCount;
		const parts = lines.slice(0, listedCount);
		if (dropped > 0) parts.push(formatProjectFilesMoreLabel(dropped));
		return parts.join("\n");
	}

	let listed = lines.length;
	// Whole entries only, and the character cap wins: a file that does not fit
	// is dropped and counted, never clipped, because half a name in the prompt
	// reads exactly like a real one. Shrinking a prefix (rather than skipping
	// ahead to whatever still fits) keeps the list a prefix plus an honest
	// remainder.
	while (listed > 0 && buildBody(listed).length > PROJECT_FILES_MAX_CHARS) {
		listed -= 1;
	}

	return {
		section: {
			title: PROJECT_FILES_SECTION_TITLE,
			body: buildBody(listed),
			layer: "documents",
			protected: true,
		},
		listed,
		more: files.length - listed,
	};
}

export function inferDocumentContextIntent(params: {
	message: string;
	documentFocused: boolean;
	hasCurrentAttachments: boolean;
	hasCarriedForwardAttachments: boolean;
	hasActiveDocument: boolean;
	hasLinkedSources: boolean;
	/** A knowledge hit already landed in this turn's Retrieved Evidence. */
	hasRetrievedEvidence?: boolean;
}): DocumentContextIntent {
	const message = params.message.trim();
	const hasTaskIntent = DOCUMENT_TASK_INTENT_RE.test(message);
	const hasAnswerIntent = DOCUMENT_ANSWER_INTENT_RE.test(message);
	const hasDocumentReference = DOCUMENT_REFERENCE_RE.test(message);
	if (params.hasLinkedSources) {
		return "direct";
	}
	const explicitDocumentSelection =
		params.hasCurrentAttachments ||
		params.hasActiveDocument ||
		/\/document\b/i.test(message) ||
		(params.documentFocused && hasDocumentReference) ||
		(params.hasCarriedForwardAttachments && hasDocumentReference);

	// Continuation: the user wants more of a document that is already in play
	// ("what else does it say", "a többit"). Reference depth (2 chunks /
	// 1,400 chars) would re-serve the same excerpt, so promote to task depth —
	// direct when the selection is explicit, matching the branch below. A
	// document must actually be in play; a bare "continue" with nothing
	// attached, retrieved or focused keeps its ordinary depth.
	const documentInPlay =
		params.hasCurrentAttachments ||
		params.hasCarriedForwardAttachments ||
		params.hasActiveDocument ||
		params.documentFocused ||
		Boolean(params.hasRetrievedEvidence);
	if (documentInPlay && DOCUMENT_CONTINUATION_INTENT_RE.test(message)) {
		return explicitDocumentSelection ? "direct" : "task";
	}

	if (explicitDocumentSelection && (hasTaskIntent || hasDocumentReference)) {
		return "direct";
	}
	if (hasTaskIntent || (params.documentFocused && hasDocumentReference)) {
		return "task";
	}
	if (hasAnswerIntent) {
		return "answer";
	}
	return "reference";
}

function buildProjectAwarenessPromptSection(
	context: ProjectReferenceContext | null,
): PromptContextSection | null {
	if (!context || context.entries.length === 0) return null;

	const entryBlocks = context.entries.map((entry) =>
		[
			`- Title: ${JSON.stringify(entry.title)}`,
			entry.objective
				? `  Objective: ${JSON.stringify(entry.objective)}`
				: "  Objective: unavailable from existing task summaries.",
			entry.summary
				? `  Summary/Checkpoint: ${JSON.stringify(entry.summary)}`
				: "  Summary/Checkpoint: unavailable from existing task summaries.",
		].join("\n"),
	);
	const omittedLine =
		context.omittedSiblingCount > 0
			? `Omitted: ${context.omittedSiblingCount} more ${
					context.source === "project_folder" ? "sibling" : "linked"
				} conversation${
					context.omittedSiblingCount === 1 ? "" : "s"
				} due to the ${
					context.source === "project_folder" ? "folder" : "continuity"
				} awareness cap.`
			: null;
	const isFolder = context.source === "project_folder";

	return {
		title: isFolder
			? "Project Folder Awareness"
			: "Project Continuity Awareness",
		body: [
			isFolder
				? "Other conversations in this Project Folder, excluding the current conversation. Use as lightweight orientation, not source evidence."
				: "Inferred from memory project/task continuity for unorganized conversations. This is lower authority than an explicit Project Folder and should be used only as lightweight orientation, not source evidence.",
			isFolder
				? null
				: `Memory Project: ${JSON.stringify(context.projectName)}`,
			...entryBlocks,
			omittedLine,
		]
			.filter((value): value is string => Boolean(value))
			.join("\n\n"),
		layer: "task_state",
		protected: false,
		llmCompactible: true,
	};
}

function buildProjectFolderSiblingPromptSection(
	promotion: ProjectFolderSiblingPromotionContext | null,
): PromptContextSection | null {
	if (!promotion) return null;

	const messageLines = promotion.messages.map((message) => {
		const role = message.role === "assistant" ? "assistant" : "user";
		return `${role}: ${clipText(message.content, 900)}`;
	});
	const omittedLine =
		promotion.omittedMessageCount > 0
			? `Omitted recent turns: ${promotion.omittedMessageCount}`
			: null;

	return {
		title: "Project Folder Sibling Context",
		body: [
			"Promoted sibling conversation from the same Project Folder because the current query matched that sibling work.",
			`Project Folder: ${JSON.stringify(promotion.projectName)}`,
			`Title: ${JSON.stringify(promotion.title)}`,
			promotion.objective
				? `Objective: ${JSON.stringify(promotion.objective)}`
				: null,
			promotion.summary
				? `Summary/Checkpoint: ${JSON.stringify(promotion.summary)}`
				: null,
			`Match score: ${promotion.score}`,
			promotion.matchedTerms.length > 0
				? `Matched terms: ${promotion.matchedTerms.join(", ")}`
				: null,
			messageLines.length > 0
				? ["Recent bounded turns:", ...messageLines].join("\n")
				: null,
			omittedLine,
		]
			.filter((value): value is string => Boolean(value))
			.join("\n\n"),
		layer: "task_state",
		protected: false,
		llmCompactible: true,
	};
}

function toTraceInclusionLevel(
	selection: PromptContextSectionSelection,
): LegacyContextTraceSectionInput["inclusionLevel"] {
	if (selection.inclusionLevel === "omitted") return "omitted";
	return selection.trimmed ? "legacy_truncated" : "legacy_full";
}

function resolveBudgetPriority(
	candidate: ContextSelectionCandidate,
): "core" | "support" | "awareness" {
	if (candidate.budgetPriority) return candidate.budgetPriority;
	if (candidate.protected) return "core";
	if (
		candidate.source === "working_set" ||
		candidate.source === "generated_output" ||
		candidate.source === "document"
	) {
		return "support";
	}
	return "awareness";
}

// ── File jobs ──────────────────────────────────────────────────
//
// `produce_file` waits only a bounded time for the file-production ledger's
// verdict, so a slow job is legitimately reported as still running and a job
// the user later re-ran with Retry settles long after its turn ended. Either
// way the persisted tool result from that turn is frozen at what was true then,
// and the next turn would otherwise still be working from "queued" — or from an
// assistant message that already promised the file.
//
// This section resolves those jobs against the CURRENT ledger at prompt-build
// time. It lists only jobs with nothing to deliver: a succeeded job's files are
// already named under "Conversation Files", so repeating them here would just
// cost tokens.
export const FILE_PRODUCTION_CONTEXT_JOB_LIMIT = 5;

export function buildFileProductionJobStatusBody(
	jobStates: FileProductionJobState[],
): string {
	const lines = jobStates.map((job) => {
		const title = job.title.trim() || "(untitled)";
		if (job.status === "failed") {
			const reason = [
				job.errorCode,
				// The ledger stores the raw failure message, and the host-side
				// failure paths (document render, storage, the sandbox adapter's
				// own catch tail) put absolute host paths in it. The tool result
				// is redacted at the point it is built; this is the same message
				// arriving by the other route, so it gets the same treatment.
				job.errorMessage
					? redactHostPathsFromFileProductionMessage(job.errorMessage)
					: null,
			]
				.filter((part): part is string => Boolean(part?.trim()))
				.join(": ");
			return `- "${title}" — FAILED, no file was produced${reason ? ` (${clipText(reason, 200)})` : ""}.`;
		}
		return `- "${title}" — still being produced, no file exists yet.`;
	});
	return lines.length > 0
		? [
				"Files requested in this conversation that do NOT exist yet. If you told the user any of these was ready, correct that now instead of repeating it.",
				...lines,
			].join("\n")
		: "";
}

async function loadFileProductionJobStatusSection(params: {
	userId: string;
	conversationId: string;
}): Promise<PromptContextSection | null> {
	const jobStates = await listConversationFileProductionJobStates({
		userId: params.userId,
		conversationId: params.conversationId,
		limit: FILE_PRODUCTION_CONTEXT_JOB_LIMIT,
	}).catch(() => [] as FileProductionJobState[]);
	const body = buildFileProductionJobStatusBody(jobStates);
	if (!body) return null;
	return {
		title: "File Jobs",
		body,
		layer: "documents",
		protected: true,
	};
}

export function selectPromptContext(params: {
	intro: string;
	message: string;
	candidates: ContextSelectionCandidate[];
	targetTokens: number;
	traceSignalReasons?: string[];
	initialCompactionMode?: Parameters<
		typeof compactContextSections
	>[0]["initialCompactionMode"];
}): SelectedPromptContext {
	const priorityOrder = { core: 0, support: 1, awareness: 2 } as const;
	const orderedCandidates = params.candidates
		.map((candidate, index) => ({ candidate, index }))
		.sort((left, right) => {
			const leftPriority = priorityOrder[resolveBudgetPriority(left.candidate)];
			const rightPriority =
				priorityOrder[resolveBudgetPriority(right.candidate)];
			if (leftPriority !== rightPriority) return leftPriority - rightPriority;
			return left.index - right.index;
		})
		.map(({ candidate }) => candidate);
	const sections: PromptContextSection[] = orderedCandidates.map(
		(candidate) => ({
			title: candidate.title,
			body: candidate.body,
			layer: candidate.layer,
			protected: candidate.protected,
		}),
	);
	const compacted = compactContextSections({
		intro: params.intro,
		message: params.message,
		sections,
		targetTokens: params.targetTokens,
		initialCompactionMode: params.initialCompactionMode,
	});
	const candidatesByTitle = new Map(
		orderedCandidates.map((candidate) => [candidate.title, candidate]),
	);
	const contextTraceSections: LegacyContextTraceSectionInput[] = [
		...compacted.sectionSelections.map((selection) => {
			const candidate = candidatesByTitle.get(selection.title);
			return {
				name: selection.title,
				source: candidate?.source ?? "session",
				body: selection.body,
				inclusionLevel: toTraceInclusionLevel(selection),
				itemIds: candidate?.itemIds ?? [],
				itemTitles: candidate?.itemTitles ?? [],
				signalReasons: candidate?.signalReasons ?? [],
				trimmed: selection.trimmed,
				protected: selection.protected,
			};
		}),
		{
			name: "Current User Message",
			source: "user",
			body: params.message,
			inclusionLevel: "legacy_full",
			signalReasons: [
				"current_user_message",
				...(params.traceSignalReasons ?? []),
			],
			trimmed: false,
			protected: false,
		},
	];

	return {
		inputValue: compacted.inputValue,
		compactionApplied: compacted.compactionApplied,
		compactionMode: compacted.compactionMode,
		layersUsed: compacted.layersUsed,
		estimatedTokens: compacted.estimatedTokens,
		contextTraceSections,
		sectionSelections: compacted.sectionSelections,
	};
}

async function loadContextCompressionPromptSnapshot(params: {
	conversationId: string;
	userId: string;
}): Promise<{ snapshot: ContextCompressionSnapshot; body: string } | null> {
	const {
		formatContextCompressionSnapshotForPrompt,
		getLatestValidContextCompressionSnapshot,
	} = await import("../context-compression");
	const snapshot = await getLatestValidContextCompressionSnapshot(params);
	if (!snapshot) return null;
	const body = formatContextCompressionSnapshotForPrompt(snapshot).trim();
	return body ? { snapshot, body } : null;
}

function selectRawSessionMessagesAfterCompressionSnapshot(params: {
	storedMessages: PromptContextMessage[];
	snapshot: ContextCompressionSnapshot | null;
}): PromptContextMessage[] {
	if (!params.snapshot) return params.storedMessages;
	const sourceEndMessageSequence = params.snapshot.sourceEndMessageSequence;
	return params.storedMessages.filter(
		(message) =>
			typeof message.messageSequence === "number" &&
			message.messageSequence > sourceEndMessageSequence,
	);
}

type SessionPromptContext = {
	sessionMessages: PromptContextMessage[];
	storedMessages: PromptContextMessage[];
	summary: string | null;
};

/**
 * Load the local continuity context for a turn: the conversation's own stored
 * messages (with message sequences for compaction-aware filtering) plus its
 * maintained conversation summary.
 *
 * `historyBeforeMessageId` ends the stored messages before that one, which a
 * resume of a reply that asked needs: the reply so far comes back as the run's
 * continuation, so the person's message and the rows the reply was saved as are
 * not read from the chat a second time.
 */
async function loadSessionPromptContext(params: {
	userId: string;
	conversationId: string;
	historyBeforeMessageId?: string;
	allowPersonalData?: boolean;
}): Promise<SessionPromptContext> {
	const [storedRows, sourceMessages, summary] = await Promise.all([
		listMessages(params.conversationId).catch(() => []),
		listContextCompressionSourceMessages(params.conversationId).catch(() => []),
		getConversationSummary({
			userId: params.userId,
			conversationId: params.conversationId,
		}).catch(() => null),
	]);
	// Only the person's own words and replies with a server-stamped
	// restricted run can be replayed to a restricted destination. Tool
	// exchanges always stay outside this projection.
	const storedMessages = rowsBefore(
		storedRows,
		params.historyBeforeMessageId,
	).filter(
		(message) =>
			params.allowPersonalData !== false ||
			message.role === "user" ||
			message.personalDataWithheld === true,
	);

	const sequenceByMessageId = new Map(
		sourceMessages.map((message) => [message.id, message.messageSequence]),
	);
	const promptMessages: PromptContextMessage[] = storedMessages
		.map((message) => ({
			id: message.id,
			role: message.role,
			content: historyContent(message),
			createdAt: message.timestamp,
			messageSequence: sequenceByMessageId.get(message.id),
			forkCopy: message.forkCopy,
			thinkingSegments:
				params.allowPersonalData === false
					? undefined
					: message.thinkingSegments,
			pictures: message.pictures,
			attachments: message.attachments?.map((attachment) => ({
				name: attachment.name,
				artifactId: attachment.artifactId,
				mimeType: attachment.mimeType,
			})),
		}))
		.sort((a, b) => a.createdAt - b.createdAt);
	const describedMessages = await withPictureDescriptions({
		userId: params.userId,
		messages: promptMessages,
	});

	return {
		sessionMessages: describedMessages,
		storedMessages: describedMessages,
		summary:
			params.allowPersonalData === false ? null : (summary?.summary ?? null),
	};
}

/**
 * Gives each earlier picture the short description kept from the turn that sent
 * its pixels, so the history says what it showed and not only its file name.
 * Pictures are the attachments a model could have been shown; a picture with no
 * description (not described yet, or the describing failed) and a lookup that
 * fails both leave the name alone, and the turn goes on.
 */
async function withPictureDescriptions(params: {
	userId: string;
	messages: PromptContextMessage[];
}): Promise<PromptContextMessage[]> {
	const pictureIds = new Set<string>();
	for (const message of params.messages) {
		for (const attachment of message.attachments ?? []) {
			if (isSeeableImage(attachment.name, attachment.mimeType)) {
				pictureIds.add(attachment.artifactId);
			}
		}
	}
	if (pictureIds.size === 0) return params.messages;
	const descriptions = await getImageDescriptions(params.userId, [
		...pictureIds,
	]).catch(() => null);
	if (!descriptions || descriptions.size === 0) return params.messages;
	return params.messages.map((message) => ({
		...message,
		attachments: message.attachments?.map((attachment) => {
			const description = descriptions.get(attachment.artifactId);
			return description ? { ...attachment, description } : attachment;
		}),
	}));
}

function summarizeForkContextProvenance(params: {
	messages: PromptContextMessage[];
	copiedForkPointMessageId?: string | null;
}): ForkContextProvenanceSummary | null {
	const inheritedMessages = params.messages.filter((message) =>
		getPromptMessageForkCopy(message),
	);
	if (inheritedMessages.length === 0) return null;

	const inheritedTurns = selectRecentRoleTurns(
		inheritedMessages,
		(message) => message.role,
		inheritedMessages.length,
	);
	return {
		inheritedMessageCount: inheritedMessages.length,
		inheritedTurnCount: inheritedTurns.length,
		forkLocalMessageCount: Math.max(
			0,
			params.messages.length - inheritedMessages.length,
		),
		sourceConversationIds: Array.from(
			new Set(
				inheritedMessages
					.map(
						(message) =>
							getPromptMessageForkCopy(message)?.sourceConversationId,
					)
					.filter((value): value is string => Boolean(value)),
			),
		),
		sourceMessageIds: Array.from(
			new Set(
				inheritedMessages
					.map((message) => getPromptMessageForkCopy(message)?.sourceMessageId)
					.filter((value): value is string => Boolean(value)),
			),
		),
		copiedForkPointMessageId: params.copiedForkPointMessageId ?? null,
	};
}

function serializePromptMessageContent(message: PromptContextMessage): string {
	const forkCopy = getPromptMessageForkCopy(message);
	if (!forkCopy) return message.content;
	return [
		`[Inherited copied turn from source conversation ${forkCopy.sourceConversationId}; source message ${forkCopy.sourceMessageId}]`,
		message.content,
	].join("\n");
}

function getPromptMessageForkCopy(message: PromptContextMessage) {
	return (
		message.forkCopy ??
		(
			message as PromptContextMessage & {
				fork_copy?: PromptContextMessage["forkCopy"];
			}
		).fork_copy ??
		null
	);
}

function resolveContextLatencyTier(params: {
	message: string;
	attachmentIds: string[];
	pictureRefCount: number;
	activeDocumentArtifactId?: string;
	reuseFrom?: ConstructedContextReuseData;
}): ContextLatencyTierResolution {
	const reasons: string[] = [];
	if (params.reuseFrom) reasons.push("reuse_context");
	if (params.attachmentIds.length > 0) reasons.push("current_attachment");
	if (params.pictureRefCount > 0) reasons.push("picture_refs");
	if (params.activeDocumentArtifactId) reasons.push("active_document");
	const trimmedMessage = params.message.trim();
	if (trimmedMessage.length > SHALLOW_CONTEXT_MAX_MESSAGE_CHARS) {
		reasons.push("long_message");
	}
	if (
		DEEP_CONTEXT_INTENT_RE.test(trimmedMessage) ||
		META_CONTEXT_INTENT_RE.test(trimmedMessage) ||
		EVIDENCE_ANSWER_INTENT_RE.test(trimmedMessage) ||
		REFINEMENT_FOLLOWUP_INTENT_RE.test(trimmedMessage)
	) {
		reasons.push("context_sensitive_intent");
	}

	if (reasons.length > 0) {
		return { tier: "deep", reasons };
	}
	return { tier: "shallow", reasons: ["simple_turn"] };
}

function buildMinimalContextDebugState(params: {
	forkProvenance?: ForkContextProvenanceSummary | null;
}): ContextDebugState {
	return {
		activeTaskId: null,
		activeTaskObjective: null,
		taskLocked: false,
		routingStage: "deterministic",
		routingConfidence: 0,
		verificationStatus: "skipped",
		selectedEvidence: [],
		selectedEvidenceBySource: [],
		forkProvenance: params.forkProvenance ?? null,
	};
}

async function buildShallowConstructedContext(params: {
	userId: string;
	conversationId: string;
	message: string;
	attachmentIds: string[];
	modelContextBudget: ReturnType<typeof deriveModelContextBudget>;
	sessionHistoryBudget: ReturnType<typeof deriveSessionHistoryBudget>;
	targetBudget: number;
	compactionThreshold: number;
	maxModelContext: number;
	historyToolMessages: HistoryToolMessagesMode;
	historyBeforeMessageId?: string;
	allowPersonalData?: boolean;
	now: Date;
}): Promise<{
	inputValue: string;
	historyMessages: ModelMessage[];
	historyWindow: ConstructedContextHistoryWindow;
	contextStatus: ConversationContextStatus;
	taskState: import("$lib/server/services/task-state/types").TaskState | null;
	contextDebug: ContextDebugState | null;
	contextTraceSections: LegacyContextTraceSectionInput[];
	turnImages: TurnImages;
	turnPictures: TurnPictureIndex;
	_reuseData?: ConstructedContextReuseData;
}> {
	const projectIdPromise = getConversationProjectId(
		params.userId,
		params.conversationId,
	).catch(() => null);
	// One read per turn, never cached across turns: unlinking a file has to take
	// effect on the very next turn, and a cache is exactly the thing that would
	// let a stale list outlive the link.
	const projectFilesPromise = readProjectFiles(projectIdPromise, params.userId);
	// A project file the user names has to reach the prompt on a short turn too:
	// the message may be one line long and the file may be its whole point, and
	// "short" is exactly what this tier is. Resolved like the deep tier resolves
	// it, and read eagerly for the same reason a not-ready attachment fails the
	// turn: the user asked for a file, so silence is not an answer.
	const projectMentionSectionPromise = Promise.all([
		projectIdPromise,
		projectFilesPromise,
	]).then(async ([projectId, projectFiles]) => {
		const sources = await mergeProjectFileMentions({
			userId: params.userId,
			conversationId: params.conversationId,
			message: params.message,
			projectId,
			projectFiles,
			attachmentIds: params.attachmentIds,
			// This tier has no linked-source section of its own, so a mention is
			// the whole set rather than an addition to one.
			storedSources: [],
		});
		if (sources.length === 0) return null;

		const artifacts = await resolveLinkedSourcePromptArtifacts({
			userId: params.userId,
			linkedSources: sources,
		});
		if (artifacts.length === 0) return null;

		const depthBudget = deriveDocumentContextDepthBudget({
			contextBudget: params.modelContextBudget,
			documentCount: artifacts.length,
			// The same intent the deep tier derives for linked sources: somebody
			// asked for this file, so its content is the task, not a reference.
			intent: "direct",
		});
		const body = await buildLinkedSourcePromptBody({
			userId: params.userId,
			message: params.message,
			artifacts,
			documentDepthBudget: depthBudget,
		});
		if (!body.trim()) return null;

		return {
			artifacts,
			section: {
				title: LINKED_SOURCES_SECTION_TITLE,
				body,
				layer: "documents",
				protected: true,
			} satisfies PromptContextSection,
		};
	});
	const [
		sessionContext,
		contextCompressionPromptSnapshot,
		activeMemoryProfileSection,
		projectFiles,
		fileProductionJobSection,
		projectMentionSection,
	] = await Promise.all([
		loadSessionPromptContext({
			userId: params.userId,
			conversationId: params.conversationId,
			historyBeforeMessageId: params.historyBeforeMessageId,
			allowPersonalData: params.allowPersonalData,
		}),
		params.allowPersonalData === false
			? null
			: loadContextCompressionPromptSnapshot({
					userId: params.userId,
					conversationId: params.conversationId,
				}).catch(() => null),
		params.allowPersonalData === false
			? null
			: projectIdPromise.then((projectId) =>
					buildActiveMemoryProfilePromptSection({
						userId: params.userId,
						conversationId: params.conversationId,
						applicableScopes: buildApplicableMemoryProfileScopes({
							conversationId: params.conversationId,
							projectId,
						}),
						modelContextBudget: params.modelContextBudget,
						now: params.now,
						message: params.message,
					}),
				),
		projectFilesPromise,
		// Cheap status-only query (no file hydration), so even the shallow
		// latency tier can afford to stay truthful about a file it promised.
		params.allowPersonalData === false
			? null
			: loadFileProductionJobStatusSection({
					userId: params.userId,
					conversationId: params.conversationId,
				}),
		projectMentionSectionPromise,
	]);
	const {
		sessionMessages,
		storedMessages,
		summary: sessionSummary,
	} = sessionContext;
	const promptSessionMessages = contextCompressionPromptSnapshot
		? selectRawSessionMessagesAfterCompressionSnapshot({
				storedMessages,
				snapshot: contextCompressionPromptSnapshot.snapshot,
			})
		: sessionMessages;
	const forkProvenanceMessages =
		storedMessages.length > 0 ? storedMessages : sessionMessages;
	const hasForkCopyProvenance = forkProvenanceMessages.some((message) =>
		getPromptMessageForkCopy(message),
	);
	const forkOrigin = hasForkCopyProvenance
		? await getConversationForkOrigin(params.conversationId).catch(() => null)
		: null;
	const forkProvenance = summarizeForkContextProvenance({
		messages: forkProvenanceMessages,
		copiedForkPointMessageId: forkOrigin?.copiedForkPointMessageId ?? null,
	});
	const allTurns = selectRecentRoleTurns(
		promptSessionMessages,
		(message) => message.role,
		promptSessionMessages.length,
	);
	const nativeHistory = buildNativeHistory({
		turns: allTurns,
		maxTokens: params.sessionHistoryBudget.totalBudget,
		toolMessages: params.historyToolMessages,
	});
	const sessionTurnContext = nativeHistory.enabled
		? {
				body: "",
				includedTurnCount: nativeHistory.includedTurnCount,
				omittedTurnCount: nativeHistory.omittedTurnCount,
				trimmed: nativeHistory.omittedTurnCount > 0,
				estimatedTokens: nativeHistory.estimatedTokens,
			}
		: serializeBudgetedRoleTurns({
				turns: allTurns,
				resolveRole: (message) => message.role,
				resolveContent: serializePromptMessageContent,
				maxTokens: params.sessionHistoryBudget.totalBudget,
			});
	const sections: PromptContextSection[] = [];
	// "Short question" is exactly the turn where naming a file still has to
	// work, so the project's file list is not deep-tier-only.
	const projectFilesSection =
		buildProjectFilesPromptSection(projectFiles)?.section ?? null;
	// A named file's content is a prompt artifact on this tier too, and the
	// context status is read by the UI: reporting zero while its content sits in
	// the prompt would be the ring lying about the turn.
	const promptArtifactCount = projectMentionSection?.artifacts.length ?? 0;

	if (contextCompressionPromptSnapshot) {
		sections.push({
			title: "Context Compression Snapshot",
			body: contextCompressionPromptSnapshot.body,
			layer: "session",
			protected: true,
			llmCompactible: true,
		});
	}

	if (sessionSummary?.trim()) {
		sections.push({
			title: "Session Summary",
			body: truncateToTokenBudget(sessionSummary, 1600),
			layer: "session",
			llmCompactible: true,
		});
	}
	if (sessionTurnContext.body) {
		sections.push({
			title: "Session Context",
			body: sessionTurnContext.body,
			layer: "session",
			protected: true,
			llmCompactible: true,
		});
	}
	if (activeMemoryProfileSection) {
		sections.push(activeMemoryProfileSection.section);
	}
	if (projectFilesSection) {
		sections.push(projectFilesSection);
	}
	// After the list, never before it: "Project Files" says what exists, this
	// says what was asked for — the same order the deep tier uses.
	if (projectMentionSection) {
		sections.push(projectMentionSection.section);
	}
	if (fileProductionJobSection) {
		sections.push(fileProductionJobSection);
	}

	const selectedPromptContext = selectPromptContext({
		intro: "Context from your recent conversation:",
		message: params.message,
		candidates: buildContextSelectionCandidates({
			sections,
			personaMemoryProfile: activeMemoryProfileSection,
			linkedSourceItems: (projectMentionSection?.artifacts ?? []).map(
				(artifact) => ({ id: artifact.id, title: artifact.name }),
			),
		}),
		targetTokens: params.targetBudget,
		initialCompactionMode: "none",
		traceSignalReasons: [
			"context_latency_tier:shallow",
			"context_latency_reason:simple_turn",
		],
	});
	const status = await updateConversationContextStatus({
		conversationId: params.conversationId,
		userId: params.userId,
		estimatedTokens: selectedPromptContext.estimatedTokens,
		compactionApplied:
			selectedPromptContext.compactionApplied ||
			selectedPromptContext.compactionMode !== "none",
		contextLimits: {
			maxModelContext: params.maxModelContext,
			compactionUiThreshold: params.compactionThreshold,
			targetConstructedContext: params.targetBudget,
		},
		compactionMode: selectedPromptContext.compactionMode,
		routingStage: "deterministic",
		routingConfidence: 0,
		verificationStatus: "skipped",
		layersUsed: selectedPromptContext.layersUsed,
		workingSetCount: 0,
		workingSetArtifactIds: [],
		workingSetApplied: false,
		taskStateApplied: false,
		promptArtifactCount: promptArtifactCount,
		recentTurnCount: sessionTurnContext.includedTurnCount,
		summary: sessionSummary || null,
	});

	return {
		inputValue: selectedPromptContext.inputValue,
		historyMessages: nativeHistory.messages,
		historyWindow: {
			includedTurnCount: sessionTurnContext.includedTurnCount,
			omittedTurnCount: sessionTurnContext.omittedTurnCount,
		},
		contextStatus: status,
		taskState: null,
		contextDebug: buildMinimalContextDebugState({
			forkProvenance,
		}),
		contextTraceSections: selectedPromptContext.contextTraceSections,
		// This tier is for turns with no attachment at all (an attachment makes
		// a turn deep), so there is no picture to send or to report.
		turnImages: noTurnImages(),
		turnPictures: emptyTurnPictureIndex(),
	};
}

/**
 * The turn's numbered pictures from the message's image uploads, the card
 * pictures attached, the open picture and the marks. The index is the one
 * numbering authority. If it cannot be built (a database hiccup) the turn goes
 * on with its uploads numbered by their place, never fails for it.
 */
async function resolveNumberedPictures(params: {
	userId: string;
	conversationId: string;
	items: Parameters<typeof attachedImagesOf>[0];
	pictureRefs: readonly PictureRef[];
	imageMarks: ImageMarksRequest | null;
	openImageArtifactId: string | null;
}): Promise<TurnPictureIndex> {
	const uploads = attachedImagesOf(params.items).map((artifact) => ({
		artifactId: artifact.id,
		name: artifact.name,
		mimeType: artifact.mimeType,
	}));
	try {
		return await resolveTurnPictures({
			userId: params.userId,
			conversationId: params.conversationId,
			uploads,
			pictureRefs: params.pictureRefs,
			openImageArtifactId: params.openImageArtifactId,
			marks: params.imageMarks,
		});
	} catch (error) {
		console.warn("[ATTACHMENTS] Pictures not numbered with the turn's others", {
			reason: error instanceof Error ? error.message : String(error),
		});
		return resolveTurnPictures({
			userId: params.userId,
			conversationId: params.conversationId,
			uploads,
			pictureRefs: [],
			openImageArtifactId: null,
			marks: null,
		});
	}
}

export async function buildConstructedContext(params: {
	userId: string;
	conversationId: string;
	message: string;
	attachmentIds?: string[];
	activeDocumentArtifactId?: string;
	attachmentTraceId?: string;
	modelId?: string;
	contextLimits?: {
		maxModelContext: number;
		compactionUiThreshold: number;
		targetConstructedContext: number;
	};
	reuseFrom?: ConstructedContextReuseData;
	// How prior-turn tool activity is replayed (provider capability).
	historyToolMessages?: HistoryToolMessagesMode;
	// The model of this turn can see images (vision/model-vision.ts): prepare
	// the pixels of the message's image attachments. Without it they are only
	// reported, so the turn can tell a model that cannot see.
	collectImages?: boolean;
	// The card pictures attached to this message and the marks drawn on one
	// picture; with the open picture (`activeDocumentArtifactId`) and the
	// uploads they are the turn's numbered pictures (images/turn-pictures.ts).
	pictureRefs?: readonly PictureRef[];
	imageMarks?: ImageMarksRequest | null;
	// A resume of a reply that asked ("Ask me first"): the history ends before this
	// message, which is the person's own. That message and every later row (the
	// segments the reply was saved as) come back as the run's continuation.
	historyBeforeMessageId?: string;
	allowPersonalData?: boolean;
	// The turn's one clock (normal-chat-context.ts reads it once per turn), so a
	// rebuild after automatic compression writes the same memory ages. Without
	// it the clock is read once here.
	now?: Date;
}): Promise<{
	inputValue: string;
	historyMessages: ModelMessage[];
	historyWindow: ConstructedContextHistoryWindow;
	contextStatus: ConversationContextStatus;
	taskState: import("$lib/server/services/task-state/types").TaskState | null;
	contextDebug: ContextDebugState | null;
	contextTraceSections: LegacyContextTraceSectionInput[];
	turnImages: TurnImages;
	turnPictures: TurnPictureIndex;
	_reuseData?: ConstructedContextReuseData;
}> {
	const now = params.now ?? new Date();
	const historyToolMessages = params.historyToolMessages ?? "native";
	const attachmentIds = params.attachmentIds ?? [];
	const targetBudget =
		params.contextLimits?.targetConstructedContext ??
		getTargetConstructedContext(params.modelId);
	const compactionThreshold =
		params.contextLimits?.compactionUiThreshold ??
		getCompactionUiThreshold(params.modelId);
	const maxModelContext =
		params.contextLimits?.maxModelContext ?? getMaxModelContext(params.modelId);
	const modelContextBudget = deriveModelContextBudget({
		maxModelContext,
		targetConstructedContext: targetBudget,
		compactionUiThreshold: compactionThreshold,
	});
	const deriveHistoryBudget = (pictureTokens: number) =>
		deriveSessionHistoryBudget({
			contextBudget: modelContextBudget,
			minTotalBudget: SESSION_HISTORY_CONTEXT_TOKENS,
			minRecentTurnCount: RECENT_TURN_COUNT,
			pictureTokens,
		});
	const sessionHistoryBudget = deriveHistoryBudget(0);
	const latencyTier = resolveContextLatencyTier({
		message: params.message,
		attachmentIds,
		pictureRefCount: params.pictureRefs?.length ?? 0,
		activeDocumentArtifactId: params.activeDocumentArtifactId,
		reuseFrom: params.reuseFrom,
	});
	if (latencyTier.tier === "shallow") {
		return buildShallowConstructedContext({
			userId: params.userId,
			conversationId: params.conversationId,
			message: params.message,
			attachmentIds,
			modelContextBudget,
			sessionHistoryBudget,
			targetBudget,
			compactionThreshold,
			maxModelContext,
			historyToolMessages,
			historyBeforeMessageId: params.historyBeforeMessageId,
			allowPersonalData: params.allowPersonalData,
			now,
		});
	}
	const projectIdPromise = getConversationProjectId(
		params.userId,
		params.conversationId,
	).catch(() => null);
	const projectFilesPromise = readProjectFiles(projectIdPromise, params.userId);
	const projectFilesSectionPromise = projectFilesPromise.then((projectFiles) =>
		buildProjectFilesPromptSection(projectFiles),
	);
	const restrictGeneratedOutput = hasNativeMemoryScopeBoundary(params.userId);
	const projectLabelPromise = getConversationProjectLabel(
		params.userId,
		params.conversationId,
	).catch(() => null);
	// A resumed reply may have received a later prohibition in an answer.
	// Only its tool path has those authored answers available to veto a read.
	const pastProjectLookupAllowed = projectLabelPromise.then((label) =>
		params.allowPersonalData !== false &&
		!params.historyBeforeMessageId &&
		namedPastChatTitle(params.message) === null &&
		label &&
		requestsPastChatLookup(params.message, label)
			? isMemoryActiveForConversation({
					userId: params.userId,
					conversationId: params.conversationId,
				}).catch(() => false)
			: false,
	);

	const [
		sessionContext,
		resolvedAttachments,
		conversationSourceArtifactIds,
		allSourceArtifactNames,
		linkedContextSources,
		workingSetCandidates,
		projectFolderLabel,
		projectFolderReferenceContext,
		projectFolderSiblingPromotion,
		forkOrigin,
		contextCompressionPromptSnapshot,
		projectId,
		projectFiles,
		projectFilesSection,
		fileProductionJobSection,
	] = await Promise.all([
		loadSessionPromptContext({
			userId: params.userId,
			conversationId: params.conversationId,
			historyBeforeMessageId: params.historyBeforeMessageId,
			allowPersonalData: params.allowPersonalData,
		}),
		resolvePromptAttachmentArtifacts(params.userId, attachmentIds),
		listConversationSourceArtifactIds(
			params.userId,
			params.conversationId,
		).catch(() => []),
		listConversationSourceArtifactNames(
			params.userId,
			params.conversationId,
		).catch(() => []),
		listConversationLinkedContextSources({
			userId: params.userId,
			conversationId: params.conversationId,
		}).catch(() => []),
		// Chained off the project's file list rather than started beside it: the
		// working-document log line reports what the turn was told about those
		// files, and it fires from inside this call (one emission, not two).
		projectFilesSectionPromise.then((projectFiles) =>
			selectWorkingSetArtifactsForPrompt(
				params.userId,
				params.conversationId,
				params.message,
				attachmentIds,
				params.activeDocumentArtifactId,
				projectFiles
					? { listed: projectFiles.listed, more: projectFiles.more }
					: null,
			).catch(() => []),
		),
		projectLabelPromise,
		pastProjectLookupAllowed.then((allowed) =>
			allowed
				? getProjectReferenceContext({
						userId: params.userId,
						conversationId: params.conversationId,
					}).catch(() => null)
				: null,
		),
		pastProjectLookupAllowed.then((allowed) =>
			allowed
				? selectProjectFolderSiblingPromotion({
						userId: params.userId,
						conversationId: params.conversationId,
						query: params.message,
					}).catch(() => null)
				: null,
		),
		getConversationForkOrigin(params.conversationId).catch(() => null),
		params.allowPersonalData === false
			? null
			: loadContextCompressionPromptSnapshot({
					userId: params.userId,
					conversationId: params.conversationId,
				}).catch(() => null),
		projectIdPromise,
		projectFilesPromise,
		projectFilesSectionPromise,
		params.allowPersonalData === false
			? null
			: loadFileProductionJobStatusSection({
					userId: params.userId,
					conversationId: params.conversationId,
				}),
	]);
	// Generated artifacts can embed earlier Memory or connector results. A
	// work-set score or a retrieval match grants no permission to replay them.
	const projectFileIds = new Set(projectFiles.map((file) => file.artifactId));
	const automaticEvidenceAllowed = (artifact: Artifact) => {
		if (
			params.allowPersonalData === false &&
			(artifact.type === "generated_output" ||
				artifact.type === "artifact" ||
				artifact.type === "work_capsule") &&
			artifact.id !== params.activeDocumentArtifactId &&
			!projectFileIds.has(artifact.id)
		)
			return false;
		return (
			!restrictGeneratedOutput ||
			isAutomaticEvidenceInConversation(artifact, params.conversationId)
		);
	};
	const workingSetArtifacts = workingSetCandidates.filter(
		automaticEvidenceAllowed,
	);
	const {
		sessionMessages,
		storedMessages,
		summary: sessionSummary,
	} = sessionContext;
	const promptSessionMessages = contextCompressionPromptSnapshot
		? selectRawSessionMessagesAfterCompressionSnapshot({
				storedMessages,
				snapshot: contextCompressionPromptSnapshot.snapshot,
			})
		: sessionMessages;
	const forkProvenanceMessages =
		storedMessages.length > 0 ? storedMessages : sessionMessages;
	const forkProvenance = summarizeForkContextProvenance({
		messages: forkProvenanceMessages,
		copiedForkPointMessageId: forkOrigin?.copiedForkPointMessageId ?? null,
	});
	const currentAttachments = resolvedAttachments.promptArtifacts;
	const currentAttachmentIds = new Set(
		currentAttachments.map((artifact) => artifact.id),
	);
	const requestedAttachmentIds = new Set(attachmentIds);
	const carriedForwardSourceIds = conversationSourceArtifactIds.filter(
		(artifactId) =>
			!requestedAttachmentIds.has(artifactId) &&
			!currentAttachmentIds.has(artifactId),
	);

	// The conversation's stored links, plus the project files this message
	// names. A mention is a linked source for this turn and nothing more — it
	// is validated with the stored links but never written to the link table.
	const turnLinkedSources = await mergeProjectFileMentions({
		userId: params.userId,
		conversationId: params.conversationId,
		message: params.message,
		projectId,
		projectFiles,
		attachmentIds,
		storedSources: linkedContextSources,
	});

	// Parallel: resolve linked sources and carried-forward attachments concurrently
	const [linkedSourceArtifacts, carriedForwardResolution] = await Promise.all([
		resolveLinkedSourcePromptArtifacts({
			userId: params.userId,
			linkedSources: turnLinkedSources,
		}).catch(() => [] as Artifact[]),
		carriedForwardSourceIds.length > 0
			? resolvePromptAttachmentArtifacts(
					params.userId,
					carriedForwardSourceIds,
				).catch(() => ({
					displayArtifacts: [] as Artifact[],
					promptArtifacts: [] as Artifact[],
					items: [] as Array<{ id: string; requestedArtifactId: string }>,
					unresolvedItems: [] as Array<{ requestedArtifactId: string }>,
				}))
			: Promise.resolve(null),
	]);

	const resolvedCarriedForwardAttachments = (
		carriedForwardResolution?.promptArtifacts ?? []
	).filter((artifact) => !currentAttachmentIds.has(artifact.id));
	if (attachmentIds.length > 0 && getConfig().contextDiagnosticsDebug) {
		console.info("[CONTEXT] Attachment resolution", {
			conversationId: params.conversationId,
			requestedAttachmentIds: attachmentIds,
			displayArtifactCount: resolvedAttachments.displayArtifacts.length,
			promptArtifactCount: currentAttachments.length,
			unresolvedAttachmentIds: resolvedAttachments.unresolvedItems.map(
				(item) => item.requestedArtifactId,
			),
		});
	}
	// The second half of the send gate (preflight is the first). When the turn's
	// model can see, a picture it can be shown needs no prepared text, so it does
	// not stop the turn here either: the same question preflight asked, answered
	// by the same function. Its pixels are collected below; what could not be
	// shown is named to the model there.
	const blockingAttachments = blockingAttachmentItems(
		resolvedAttachments.unresolvedItems,
		{
			exemptImages: params.collectImages === true,
			...(params.imageMarks?.uploadArtifactId
				? { markedArtifactId: params.imageMarks.uploadArtifactId }
				: {}),
		},
	);
	if (blockingAttachments.length > 0) {
		throw new AttachmentReadinessError(
			"One or more attached files could not be prepared for chat. Remove the file or upload a supported text-readable document.",
			blockingAttachments.map((item) => item.requestedArtifactId),
		);
	}
	// The pictures are prepared while the rest of the context is selected, and
	// awaited where their size first matters (the history budget below). They
	// come from every attachment, not from `currentAttachments`: a picture
	// needs no extracted text to be looked at. A rebuild after compression
	// reuses the first build's.
	const turnPicturesPromise = params.reuseFrom
		? Promise.resolve(params.reuseFrom.turnPictures)
		: resolveNumberedPictures({
				userId: params.userId,
				conversationId: params.conversationId,
				items: resolvedAttachments.items,
				pictureRefs: params.pictureRefs ?? [],
				imageMarks: params.imageMarks ?? null,
				openImageArtifactId: params.activeDocumentArtifactId ?? null,
			});
	const turnImagesPromise = params.reuseFrom
		? Promise.resolve(params.reuseFrom.turnImages)
		: turnPicturesPromise.then((index) =>
				resolveTurnImages({
					items: resolvedAttachments.items,
					collect: params.collectImages === true,
					numberOf: uploadNumberOf(index),
					extras: extraPicturesOf(index, {
						userId: params.userId,
						conversationId: params.conversationId,
					}),
				}),
			);
	const retrievalSelection = resolveWorkingDocumentSelection({
		artifacts: dedupeById([
			...currentAttachments,
			...linkedSourceArtifacts,
			...workingSetArtifacts,
		]),
		message: params.message,
		attachmentIds,
		activeDocumentArtifactId: params.activeDocumentArtifactId,
		currentConversationId: params.conversationId,
	});

	let currentMessageEmbedding: number[] = [];
	let previousMessageEmbedding: number[] = [];
	const previousUserMessage = sessionMessages
		.slice()
		.reverse()
		.find((message) => message.role === "user")?.content;

	// Fire topic-shift embedding as a non-blocking background promise.
	// If TEI resolves before we need it, we get topic-shift detection for free.
	// If not, we skip it — fallback handles empty embeddings gracefully.
	let topicShiftResult: number[][] | null = null;
	if (previousUserMessage && params.message) {
		embedTexts([params.message, previousUserMessage])
			.then((r) => {
				topicShiftResult = r;
			})
			.catch(() => {});
	}

	// Yield a microtask tick so the .then() above can run if the promise
	// was already resolved (e.g. TEI cache hit or extremely fast embedder).
	await new Promise<void>((resolve) => setTimeout(resolve, 0));

	const topicShiftEmbeddings = topicShiftResult ?? [];
	if (topicShiftEmbeddings.length >= 2) {
		currentMessageEmbedding = topicShiftEmbeddings[0] ?? [];
		previousMessageEmbedding = topicShiftEmbeddings[1] ?? [];
	}

	const topicShift = detectTopicShift({
		currentMessageEmbedding,
		previousMessageEmbedding,
	});

	const topicShiftSuppressesCarryover = shouldSuppressCarryover({
		isShift: topicShift.isShift,
		hasExplicitResetSignal: retrievalSelection.retrieval.hasExplicitResetSignal,
		turnsSinceLastShift: 0,
	});
	const suppressCarryover =
		retrievalSelection.retrieval.suppressGeneratedCarryover ||
		topicShiftSuppressesCarryover;
	const carriedForwardAttachments = suppressCarryover
		? []
		: resolvedCarriedForwardAttachments;
	const allAttachmentContextIds = new Set([
		...attachmentIds,
		...currentAttachments.map((artifact) => artifact.id),
		...linkedSourceArtifacts.map((artifact) => artifact.id),
		...(suppressCarryover ? [] : carriedForwardSourceIds),
		...carriedForwardAttachments.map((artifact) => artifact.id),
	]);

	const relevantArtifacts = (
		params.reuseFrom
			? params.reuseFrom.relevantArtifacts
			: await findRelevantKnowledgeArtifacts({
					userId: params.userId,
					query: params.message,
					excludeConversationId: params.conversationId,
					currentConversationId: params.conversationId,
					limit: deriveRelevantKnowledgeArtifactLimit(targetBudget),
					preferredArtifactId:
						retrievalSelection.retrieval.preferredArtifactId ?? undefined,
					preferredGeneratedFamilyId:
						retrievalSelection.retrieval.preferredGeneratedFamilyId,
					suppressGeneratedCarryover: suppressCarryover,
					includeGeneratedOutput: params.allowPersonalData !== false,
				}).catch(() => [] as Artifact[])
	).filter(automaticEvidenceAllowed);
	const contextSelection = resolveWorkingDocumentSelection({
		artifacts: dedupeById([
			...currentAttachments,
			...linkedSourceArtifacts,
			...workingSetArtifacts,
			...relevantArtifacts,
		]),
		message: params.message,
		attachmentIds,
		activeDocumentArtifactId: params.activeDocumentArtifactId,
		preferredGeneratedArtifactId:
			retrievalSelection.retrieval.preferredArtifactId,
		currentConversationId: params.conversationId,
	});
	const documentFocused = contextSelection.documentFocused;

	const previousPreparation = params.reuseFrom?.preparedContext;
	const deterministicPreparation = {
		taskState: null,
		routingStage: "deterministic" as const,
		routingConfidence: 0,
		verificationStatus: "fallback" as const,
		selectedArtifacts: dedupeById([
			...currentAttachments,
			...workingSetArtifacts,
		]),
	};
	const preparedContext =
		params.allowPersonalData === false
			? {
					...deterministicPreparation,
					selectedArtifacts: dedupeById([
						...deterministicPreparation.selectedArtifacts,
						...relevantArtifacts,
					]),
				}
			: previousPreparation?.selectedArtifacts.every(
						(artifact) =>
							allAttachmentContextIds.has(artifact.id) ||
							automaticEvidenceAllowed(artifact),
					)
				? previousPreparation
				: await prepareTaskContext({
						userId: params.userId,
						conversationId: params.conversationId,
						message: params.message,
						attachmentIds,
						activeDocumentArtifactId: params.activeDocumentArtifactId,
						targetConstructedContext: targetBudget,
						currentAttachments,
						workingSetArtifacts,
						relevantArtifacts,
					}).catch(() => deterministicPreparation);
	const taskState = preparedContext.taskState;
	const selectedEvidence = preparedContext.selectedArtifacts.filter(
		(artifact) =>
			!allAttachmentContextIds.has(artifact.id) &&
			automaticEvidenceAllowed(artifact),
	);

	const promptArtifacts = new Map<string, Artifact>();
	for (const artifact of [
		...currentAttachments,
		...linkedSourceArtifacts,
		...carriedForwardAttachments,
		...selectedEvidence,
	]) {
		promptArtifacts.set(artifact.id, artifact);
	}
	const documentContextIntent = inferDocumentContextIntent({
		message: params.message,
		documentFocused,
		hasCurrentAttachments: currentAttachments.length > 0,
		hasCarriedForwardAttachments: carriedForwardAttachments.length > 0,
		hasActiveDocument: Boolean(params.activeDocumentArtifactId),
		hasLinkedSources: linkedSourceArtifacts.length > 0,
		hasRetrievedEvidence: selectedEvidence.length > 0,
	});
	const documentDepthBudget = deriveDocumentContextDepthBudget({
		contextBudget: modelContextBudget,
		documentCount: promptArtifacts.size,
		intent: documentContextIntent,
	});
	const [artifactSnippets, activeMemoryProfileSection] = await Promise.all([
		params.reuseFrom
			? Promise.resolve(params.reuseFrom.artifactSnippets)
			: getPromptArtifactSnippets({
					userId: params.userId,
					artifacts: Array.from(promptArtifacts.values()),
					query: params.message,
					perArtifactLimit: documentDepthBudget.perArtifactLimit,
					perArtifactCharBudget: documentDepthBudget.perArtifactCharBudget,
					totalCharBudget: documentDepthBudget.totalCharBudget,
					useFullContent: documentDepthBudget.useFullContent,
				}).catch(() => new Map<string, string>()),
		params.allowPersonalData === false
			? null
			: buildActiveMemoryProfilePromptSection({
					userId: params.userId,
					conversationId: params.conversationId,
					applicableScopes: buildApplicableMemoryProfileScopes({
						conversationId: params.conversationId,
						projectId,
						documentArtifactIds: [
							params.activeDocumentArtifactId,
							...promptArtifacts.keys(),
						],
					}),
					modelContextBudget,
					now,
					message: params.message,
				}),
	]);

	const allTurns = selectRecentRoleTurns(
		promptSessionMessages,
		(message) => message.role,
		promptSessionMessages.length,
	);

	// The pictures ride in the newest turn, so the history gives up their
	// tokens: each prepared picture by its own size, never a flat 1,600.
	const turnImages = await turnImagesPromise;
	const turnPictures = await turnPicturesPromise;
	const historyTokenBudget = deriveHistoryBudget(
		sumTurnImageTokens(turnImages.pictureImages),
	).totalBudget;
	const nativeHistory = buildNativeHistory({
		turns: allTurns,
		maxTokens: historyTokenBudget,
		toolMessages: historyToolMessages,
	});
	const sessionTurnContext = nativeHistory.enabled
		? {
				body: "",
				includedTurnCount: nativeHistory.includedTurnCount,
				omittedTurnCount: nativeHistory.omittedTurnCount,
				trimmed: nativeHistory.omittedTurnCount > 0,
				estimatedTokens: nativeHistory.estimatedTokens,
			}
		: serializeBudgetedRoleTurns({
				turns: allTurns,
				resolveRole: (message) => message.role,
				resolveContent: serializePromptMessageContent,
				maxTokens: historyTokenBudget,
			});
	const recentTurnCount = sessionTurnContext.includedTurnCount;
	const sections: PromptContextSection[] = [];
	const projectFolderSection =
		buildProjectFolderPromptSection(projectFolderLabel);
	const projectFolderAwarenessSection = buildProjectAwarenessPromptSection(
		projectFolderReferenceContext,
	);
	const projectFolderSiblingSection = buildProjectFolderSiblingPromptSection(
		projectFolderSiblingPromotion,
	);

	if (projectFolderSection) {
		sections.push(projectFolderSection);
	}
	if (projectFolderAwarenessSection) {
		sections.push(projectFolderAwarenessSection);
	}
	if (projectFolderSiblingSection) {
		sections.push(projectFolderSiblingSection);
	}
	if (projectFilesSection) {
		sections.push(projectFilesSection.section);
	}

	if (taskState) {
		sections.push({
			title: "Task State",
			body: formatTaskStateForPrompt(taskState),
			layer: "task_state",
			protected: true,
		});
	}

	const attachmentContext =
		currentAttachments.length > 0
			? serializeBudgetedAttachments({
					artifacts: currentAttachments,
					snippets: buildCurrentAttachmentSnippetMap({
						artifacts: currentAttachments,
						snippets: artifactSnippets,
					}),
					message: params.message,
					...deriveCurrentTurnAttachmentBudget({
						contextBudget: modelContextBudget,
						attachmentCount: currentAttachments.length,
						minTotalBudget: ATTACHMENT_PROMPT_TOKEN_BUDGET,
						minPerAttachmentBudget: documentFocused
							? ATTACHMENT_TASK_PER_ATTACHMENT_TOKEN_BUDGET
							: ATTACHMENT_EXCERPT_PER_ATTACHMENT_TOKEN_BUDGET,
					}),
				})
			: null;
	const serializedCurrentAttachments = attachmentContext?.body ?? "";
	const serializedAttachmentBody = extractSerializedAttachmentBody(
		serializedCurrentAttachments,
	);

	if (currentAttachments.length > 0) {
		logAttachmentTrace("constructed_context", {
			traceId: params.attachmentTraceId ?? null,
			conversationId: params.conversationId,
			emitted: true,
			promptArtifactIds: currentAttachments.map((artifact) => artifact.id),
			promptArtifactNames: currentAttachments.map((artifact) => artifact.name),
			sectionTokenEstimate: estimateTokenCount(serializedCurrentAttachments),
			...summarizeAttachmentTraceText(serializedAttachmentBody, 420),
		});
		if (!hasMeaningfulAttachmentText(serializedAttachmentBody)) {
			throw new AttachmentReadinessError(
				"Attached file content was missing from the constructed context. Remove the file and upload it again before sending.",
				attachmentIds,
			);
		}
		sections.push({
			title: "Current Attachments",
			body: serializedCurrentAttachments,
			layer: "documents",
			protected: true,
		});
	}
	if (attachmentIds.length > 0) {
		if (getConfig().contextDiagnosticsDebug) {
			console.info("[CONTEXT] Attachment section emitted", {
				conversationId: params.conversationId,
				emitted: currentAttachments.length > 0,
				promptArtifactCount: currentAttachments.length,
			});
		}
		if (currentAttachments.length === 0) {
			logAttachmentTrace("constructed_context", {
				traceId: params.attachmentTraceId ?? null,
				conversationId: params.conversationId,
				emitted: false,
				promptArtifactIds: [],
				promptArtifactNames: [],
				sectionTokenEstimate: 0,
				contentLength: 0,
				contentPreview: null,
				contentHash: null,
			});
		}
	}

	const linkedSourceContext = await buildLinkedSourcePromptBody({
		userId: params.userId,
		message: params.message,
		artifacts: linkedSourceArtifacts,
		documentDepthBudget,
		snippets: artifactSnippets,
	});
	if (linkedSourceContext.trim()) {
		sections.push({
			title: LINKED_SOURCES_SECTION_TITLE,
			body: linkedSourceContext,
			layer: "documents",
			protected: true,
		});
	}

	const carriedForwardAttachmentContext =
		carriedForwardAttachments.length > 0
			? (() => {
					const carriedForwardBudget = deriveExplicitSourceSetBudget({
						contextBudget: modelContextBudget,
						sourceCount: carriedForwardAttachments.length,
						minTotalBudget: ATTACHMENT_PROMPT_TOKEN_BUDGET,
						minPerSourceBudget: documentFocused
							? ATTACHMENT_TASK_PER_ATTACHMENT_TOKEN_BUDGET
							: ATTACHMENT_EXCERPT_PER_ATTACHMENT_TOKEN_BUDGET,
					});
					return serializeBudgetedAttachments({
						artifacts: carriedForwardAttachments,
						snippets: buildCurrentAttachmentSnippetMap({
							artifacts: carriedForwardAttachments,
							snippets: artifactSnippets,
						}),
						message: params.message,
						totalBudget: carriedForwardBudget.totalBudget,
						taskPerAttachmentBudget: carriedForwardBudget.perSourceBudget,
						excerptPerAttachmentBudget: carriedForwardBudget.perSourceBudget,
					});
				})()
			: null;
	if (carriedForwardAttachmentContext?.body) {
		sections.push({
			title: "Attached Sources",
			body: carriedForwardAttachmentContext.body,
			layer: "documents",
			protected: true,
		});
	}

	const sourceArtifactNames = allSourceArtifactNames ?? [];
	if (sourceArtifactNames.length > 0) {
		const registryBody = sourceArtifactNames
			.map((f) => `- ${f.name}`)
			.join("\n");
		sections.push({
			title: "Conversation Files",
			body: registryBody,
			layer: "documents",
			protected: true,
		});
	}
	// Sits right after the file registry on purpose: "Conversation Files" is
	// what EXISTS, this is what was asked for and does not.
	if (fileProductionJobSection) {
		sections.push(fileProductionJobSection);
	}

	if (selectedEvidence.length > 0) {
		const evidenceBudget = deriveExplicitSourceSetBudget({
			contextBudget: modelContextBudget,
			sourceCount: selectedEvidence.length,
			minTotalBudget: WORKING_SET_PROMPT_TOKEN_BUDGET,
			minPerSourceBudget: Math.min(
				WORKING_SET_DOCUMENT_TOKEN_BUDGET,
				WORKING_SET_OUTPUT_TOKEN_BUDGET,
			),
		});
		const retrievedEvidenceTokenBudget = Math.min(
			evidenceBudget.totalBudget,
			documentDepthBudget.totalTokenBudget,
		);
		sections.push({
			title: "Retrieved Evidence",
			body: serializeWorkingSetArtifacts({
				artifacts: selectedEvidence,
				snippets: artifactSnippets,
				totalTokenBudget: retrievedEvidenceTokenBudget,
				documentTokenBudget: evidenceBudget.perSourceBudget,
				outputTokenBudget: evidenceBudget.perSourceBudget,
				perArtifactCharBudget: documentDepthBudget.perArtifactCharBudget,
			}),
			layer: "working_set",
			protected: false,
		});
	}

	if (contextCompressionPromptSnapshot) {
		sections.push({
			title: "Context Compression Snapshot",
			body: contextCompressionPromptSnapshot.body,
			layer: "session",
			protected: true,
			llmCompactible: true,
		});
	}

	if (sessionSummary?.trim()) {
		sections.push({
			title: "Session Summary",
			body: truncateToTokenBudget(sessionSummary, 1600),
			layer: "session",
			llmCompactible: true,
		});
	}

	if (sessionTurnContext.body) {
		sections.push({
			title: "Session Context",
			body: sessionTurnContext.body,
			layer: "session",
			protected: true,
			llmCompactible: true,
		});
	}

	if (activeMemoryProfileSection) {
		sections.push(activeMemoryProfileSection.section);
	}

	const effectiveSections = [
		...(await rerankHistoricalSections({
			enabled: canUseTeiReranker(),
			message: params.message,
			taskObjective: taskState?.objective ?? null,
			sections,
			rerankSections: async ({ query, candidates }) => {
				const reranked = await rerankItems({
					query,
					items: candidates,
					getText: (section) =>
						[
							section.title,
							section.layer ? `Layer: ${section.layer}` : null,
							truncateToTokenBudget(section.body, 240),
						]
							.filter((value): value is string => Boolean(value))
							.join("\n\n"),
					maxTexts: Math.min(6, candidates.length),
				});
				if (!reranked || reranked.items.length === 0) {
					return null;
				}

				const keepCount = Math.max(
					2,
					Math.min(4, Math.ceil(candidates.length / 2)),
				);
				return {
					selectedTitles: reranked.items
						.slice(0, keepCount)
						.map(({ item }) => item.title),
					confidence: reranked.confidence,
				};
			},
			logPrefix: "[CONTEXT]",
		}).catch(() => sections)),
	];

	const intro = suppressCarryover
		? "You are receiving a compacted conversation context bundle. Use it as the working context for this turn."
		: "Context from your conversation history:";

	const selectedPromptContext = selectPromptContext({
		intro,
		message: params.message,
		candidates: buildContextSelectionCandidates({
			sections: effectiveSections,
			attachmentContext,
			carriedForwardAttachmentContext,
			projectFolderSiblingPromotion,
			personaMemoryProfile: activeMemoryProfileSection,
			documentContextIntent,
			documentDepthBudget,
			linkedSourceItems: linkedSourceArtifacts.map((artifact) => ({
				id: artifact.id,
				title: artifact.name,
			})),
			evidenceItems: selectedEvidence.map((artifact) => ({
				id: artifact.id,
				title: artifact.name,
			})),
		}),
		targetTokens: targetBudget,
		initialCompactionMode: "none",
		traceSignalReasons: [
			"context_latency_tier:deep",
			...latencyTier.reasons.map(
				(reason) => `context_latency_reason:${reason}`,
			),
		],
	});

	const status = await updateConversationContextStatus({
		conversationId: params.conversationId,
		userId: params.userId,
		estimatedTokens: selectedPromptContext.estimatedTokens,
		compactionApplied:
			selectedPromptContext.compactionApplied ||
			selectedPromptContext.compactionMode !== "none",
		contextLimits: {
			maxModelContext,
			compactionUiThreshold: compactionThreshold,
			targetConstructedContext: targetBudget,
		},
		compactionMode: selectedPromptContext.compactionMode,
		routingStage: preparedContext.routingStage,
		routingConfidence: preparedContext.routingConfidence,
		verificationStatus: preparedContext.verificationStatus,
		layersUsed: selectedPromptContext.layersUsed,
		workingSetCount: selectedEvidence.length,
		workingSetArtifactIds: selectedEvidence.map((artifact) => artifact.id),
		workingSetApplied: selectedEvidence.length > 0,
		taskStateApplied: Boolean(taskState),
		promptArtifactCount: promptArtifacts.size,
		recentTurnCount,
		summary: sessionSummary || null,
	});

	return {
		inputValue: selectedPromptContext.inputValue,
		historyMessages: nativeHistory.messages,
		historyWindow: {
			includedTurnCount: sessionTurnContext.includedTurnCount,
			omittedTurnCount: sessionTurnContext.omittedTurnCount,
		},
		contextStatus: status,
		taskState,
		contextDebug: await getContextDebugState(
			params.userId,
			params.conversationId,
		)
			.then((debug) =>
				debug
					? {
							...debug,
							forkProvenance,
						}
					: ({
							activeTaskId: null,
							activeTaskObjective: null,
							taskLocked: false,
							routingStage: preparedContext.routingStage,
							routingConfidence: preparedContext.routingConfidence,
							verificationStatus: preparedContext.verificationStatus,
							selectedEvidence: [],
							selectedEvidenceBySource: [],
							forkProvenance,
						} satisfies ContextDebugState),
			)
			.catch(() =>
				forkProvenance
					? ({
							activeTaskId: null,
							activeTaskObjective: null,
							taskLocked: false,
							routingStage: preparedContext.routingStage,
							routingConfidence: preparedContext.routingConfidence,
							verificationStatus: preparedContext.verificationStatus,
							selectedEvidence: [],
							selectedEvidenceBySource: [],
							forkProvenance,
						} satisfies ContextDebugState)
					: null,
			),
		contextTraceSections: selectedPromptContext.contextTraceSections,
		turnImages,
		turnPictures,
		_reuseData: params.reuseFrom
			? undefined
			: {
					relevantArtifacts,
					preparedContext,
					artifactSnippets,
					turnImages,
					turnPictures,
				},
	};
}
