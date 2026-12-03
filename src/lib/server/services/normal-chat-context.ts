import type { ModelMessage } from "ai";
import type { ModelId } from "$lib/model-types";
import { isProviderModelId } from "$lib/model-types";
import type { ToolCallEntry } from "$lib/server/services/messages-types";
import type {
	ImageMarksRequest,
	PictureRef,
} from "$lib/shared/artifacts/image-body";
import type { InstructionScopeApplication } from "$lib/shared/instructions";
import { resolveInstructionScopeApplication } from "$lib/shared/instructions";
import { describeLocalMoment } from "$lib/shared/time-zone";
import { estimateTokenCount } from "$lib/utils/tokens";
import {
	getConfig,
	getImageReferenceCap,
	isImageMakingConfigured,
	type ModelConfig,
	type RuntimeConfig,
} from "../config-store";
import { getSystemPrompt } from "../prompts";
import { rowsBefore, truncateToTokenBudget } from "../utils/prompt-context";
import {
	logAttachmentTrace,
	summarizeAttachmentSectionInInput,
} from "./attachment-trace";
import {
	deriveModelContextBudget,
	deriveSessionHistoryBudget,
	fitContextLimitsToRequest,
	type RequestRoom,
} from "./chat-turn/context-budget";
import { measureContextRoomParts } from "./chat-turn/context-room-parts";
import {
	buildConstructedContext,
	type ConstructedContextReuseData,
} from "./chat-turn/context-selection";
import {
	buildLegacyContextTrace,
	type ContextTraceContextSource,
	type ContextTraceSource,
	emitContextTrace,
	type LegacyContextTraceSectionInput,
} from "./chat-turn/context-trace";
import {
	estimateHistoryMessagesTokens,
	storedToolCallDigests,
} from "./chat-turn/conversation-history";
import { buildOutboundSystemPrompt } from "./chat-turn/outbound-system-prompt";
import { buildProactiveConnectorContext } from "./chat-turn/proactive-connector-context";
import type { ReasoningDepthEffort } from "./chat-turn/reasoning-depth-effort";
import type { Capability } from "./connections/registry";
import type { ContextCompressionControlSender } from "./context-compression";
import {
	emptyTurnPictureIndex,
	type TurnPictureIndex,
} from "./images/turn-pictures";
import type { ResolvedTurnInstructions } from "./instructions";
import { inferModelContextWindow } from "./model-context";
import {
	getDefaultNormalChatContextPreparationPlan,
	type NormalChatContextPreparationActivityCallback,
	type NormalChatContextPreparationStageTiming,
	runNormalChatContextPreparationStages,
} from "./normal-chat-context-preparation";
import {
	resolveFetchContentCharCap,
	sanitizeFetchUrlInput,
} from "./normal-chat-tools/fetch-url";
import { resolveModelContextTokens } from "./normal-chat-tools/model-context-tokens";
import {
	buildToolResultCacheKey,
	setCachedToolResult,
} from "./normal-chat-tools/tool-result-cache";
import type { GroundedWebResult } from "./parallel-search/types";
import { noteWebPrefetch } from "./url-provenance";
import {
	buildTurnImageGuidance,
	type LabelledPicture,
	type NumberedTurnImage,
	noTurnImages,
	sumTurnImageTokens,
	type TurnImages,
} from "./vision/turn-images";

export { buildOutboundSystemPrompt } from "./chat-turn/outbound-system-prompt";

const UNKNOWN_PROVIDER_MAX_MODEL_CONTEXT_FALLBACK = 150_000;
const CURRENT_USER_MESSAGE_MARKER = "## Current User Message\n";
const NORMAL_CHAT_PROMPT_OVERHEAD_RESERVE_TOKENS = 512;
const NORMAL_CHAT_PROMPT_OVERHEAD_RESERVE_RATIO = 0.16;
const NORMAL_CHAT_PROMPT_MAX_OVERHEAD_RESERVE_TOKENS = 48_000;
const NORMAL_CHAT_PROMPT_TOKEN_SAFETY_FACTOR = 1.2;
const NORMAL_CHAT_CONTEXT_LOG_PREFIX = "[NORMAL_CHAT_CONTEXT]";
// Upper bound on a server-side web prefetch made while building the turn
// context. Live Parallel Extract fetches occasionally spike to 25-42s (see
// parallel-search/fetch-url.ts); without a bound a cache-missing pasted URL
// could stall the START of the turn indefinitely. On timeout we abort the
// underlying request and degrade gracefully (no prefetched tool calls). Kept
// within the design review's 10-15s guidance.
const PREFETCH_TIMEOUT_MS = 12_000;

export type AuthenticatedPromptUser = {
	id: string;
	displayName?: string | null;
	email?: string | null;
};

export type PromptContextLimits = {
	maxModelContext: number;
	compactionUiThreshold: number;
	targetConstructedContext: number;
};

export type NormalChatContextModelConfig = ModelConfig & {
	contextLimits?: PromptContextLimits;
	providerId?: string | null;
};

export type PreparedOutboundChatContext = {
	inputValue: string;
	// Per-turn guidance (date, response language, reasoning contract) that
	// the run appends AFTER the current user message, so the system message
	// plus tool catalogue stays a cacheable prefix (see buildTurnGuidance).
	turnGuidance: string;
	// Prior turns as native model messages (empty when NATIVE_HISTORY_ENABLED
	// is off, in which case they are inside inputValue as "Session Context").
	historyMessages: ModelMessage[];
	// The pictures of the current message, prepared for the model: empty unless
	// the turn's model can see (`collectImages`). They ride in the user message
	// the run builds (vision/turn-images.ts's buildCurrentUserMessage).
	currentImages: NumberedTurnImage[];
	// Every picture of the message the model is sent (uploads, card pictures, the
	// open picture, the marked copy), labelled and in number order. The only
	// input `buildCurrentUserMessage` reads and what `viewing_images` counts;
	// `currentImages` stays the uploads alone and feeds
	// `scheduleImageDescriptions` (an image file is never described, R15).
	turnPictureImages: LabelledPicture[];
	// The turn's picture index: the one numbering authority, handed to the tools.
	turnPictures: TurnPictureIndex;
	systemPrompt: string;
	contextStatus?: import("$lib/server/services/knowledge/context-types").ConversationContextStatus;
	taskState?: import("$lib/server/services/task-state/types").TaskState | null;
	contextDebug?:
		| import("$lib/server/services/knowledge/context-types").ContextDebugState
		| null;
	contextTraceSections?: LegacyContextTraceSectionInput[];
	prefetchedToolCalls?: ToolCallEntry[];
	// Native tool-call/tool-result message pair for a server-prefetched
	// pasted-URL fetch (see maybePrefetchWebSearch), placed AFTER the current
	// user message so the model sees a completed fetch_url exchange instead
	// of re-issuing the call itself. Empty when there was nothing to
	// prefetch, or when prefetchToolMessages is "flatten": a provider requiring
	// actual model reasoning on assistant tool calls gets retrieved evidence in
	// inputValue instead. Legacy historyToolMessages: "flatten" also inlines it.
	prefetchedToolMessages?: ModelMessage[];
	outputTokenBudget?: OutputTokenBudget;
	contextLimits: PromptContextLimits;
	contextPreparationTimings?: NormalChatContextPreparationStageTiming[];
	// Which instruction sections this turn's system prompt actually received,
	// derived here (where the sections are decided) rather than re-read at
	// completion: the persisted record has to describe the prompt the model
	// got, not the settings row as it stands when the turn finishes. Absent
	// when no scope applied.
	instructionsApplied?: InstructionScopeApplication;
};

export type OutputTokenBudget = {
	configuredMaxTokens: number | null;
	effectiveMaxTokens: number | null;
	outputReserve: number;
	outputReserveClamped: boolean;
};

function containsDirectHttpUrl(value: string): boolean {
	return DIRECT_HTTP_URL_RE.test(value);
}

// Wikipedia-style URLs contain parentheses ("/Cork_(city)"), so a ")" only
// ends the URL when it is unbalanced — a markdown "[text](url)" wrapper or a
// parenthetical around the link. Trailing sentence punctuation is dropped.
export function extractPastedUrls(value: string): string[] {
	const matches = value.match(/https?:\/\/[^\s<>\]"']+/gi) ?? [];
	return matches
		.map((raw) => {
			let url = raw.replace(/[.,;:!?]+$/, "");
			while (
				url.endsWith(")") &&
				(url.match(/\(/g) ?? []).length < (url.match(/\)/g) ?? []).length
			) {
				url = url.slice(0, -1).replace(/[.,;:!?]+$/, "");
			}
			return url;
		})
		.filter((url) => url.length > 0)
		.slice(0, 5);
}

type ConstructedContextResult = Awaited<
	ReturnType<typeof buildConstructedContext>
>;

// The turn-derived inputs to `buildConstructedContext`. Built once per turn so
// the initial build and the post-compression rebuild cannot drift apart (a
// rebuild that silently dropped `historyToolMessages` switched flattened-history
// providers back to native history after compression).
type ConstructedContextTurnParams = Omit<
	Parameters<typeof buildConstructedContext>[0],
	"reuseFrom"
>;

type AutomaticContextCompressionOutcome =
	| "not_needed"
	| "not_possible"
	| "failed"
	| "succeeded";

// Why automatic compression judged this turn's context too big:
// - prompt_over_budget: system prompt + packet + turn guidance + native
//   history (everything the provider is sent that is known before the model
//   call) no longer fits the prompt budget.
// - history_window_trimmed: older post-snapshot turns did not fit the session
//   history budget and were dropped from the prompt; compression summarizes
//   them instead of losing them.
type AutomaticContextCompressionTrigger =
	| "prompt_over_budget"
	| "history_window_trimmed";

type AutomaticContextCompressionResult = {
	context: ConstructedContextResult | null;
	outcome: AutomaticContextCompressionOutcome;
	reason: string;
	attempted: boolean;
	trigger?: AutomaticContextCompressionTrigger;
	beforeInputTokensWithSafety?: number;
	historyTokensWithSafety?: number;
	omittedHistoryTurnCount?: number;
	sourceMessageCount?: number;
	snapshotId?: string | null;
};

type OutboundChatContextPreparationState = {
	inputValue: string;
	historyMessages?: ModelMessage[];
	historyWindow?: ConstructedContextResult["historyWindow"];
	turnImages?: TurnImages;
	turnPictures?: TurnPictureIndex;
	contextStatus?: import("$lib/server/services/knowledge/context-types").ConversationContextStatus;
	taskState?: import("$lib/server/services/task-state/types").TaskState | null;
	contextDebug?:
		| import("$lib/server/services/knowledge/context-types").ContextDebugState
		| null;
	contextTraceSections?: LegacyContextTraceSectionInput[];
	prefetchedToolCalls: ToolCallEntry[];
	prefetchedToolMessages: ModelMessage[];
	reuseData?: ConstructedContextReuseData;
	baseSystemPrompt?: string;
	systemPrompt?: string;
	contextLimits?: PromptContextLimits;
	automaticCompression?: AutomaticContextCompressionResult;
	outputTokenBudget?: OutputTokenBudget;
};

// Used by maybePrefetchWebSearch (server-side pasted-URL prefetch — a
// distinct feature from tool-usage guidance text, and NOT part of what G1
// removed) to detect a pasted URL in the latest user message.
const DIRECT_HTTP_URL_RE = /https?:\/\/[^\s<>\]"']+/i;

// ADR-0061: the reasoning-depth ladder collapsed to a single thinking
// toggle. "thorough" (thinking on) still applies the "standard" contract
// below; "quick" (thinking off, applied profile "off") gets a single line —
// no header, no grounding-pressure paragraph, no tool-budget line, since
// there is nothing profile-specific left to say (its tool/web budgets match
// "standard" exactly). "extended"/"maximum" are unreachable from the
// current toggle but stay implemented since DepthAppliedProfile and old
// persisted messages still reference them.
function buildReasoningDepthEffortGuard(effort: ReasoningDepthEffort): string {
	const profile = effort.depthMetadata.appliedProfile;
	if (profile === "off") {
		// Quick mode: without private reasoning the model reaches for tools it
		// would otherwise have decided it did not need (a research_web call to
		// look up "typical October weather" before a packing list), which
		// costs the seconds the mode exists to save. That limit left asking out,
		// and the model decides on its first tokens: a Hungarian message often
		// opened with a sentence leading into its questions and then wrote them
		// as text, or stopped mid-word, where the card belonged. The last
		// sentence sends such a question to ask_user, before any text
		// (chat-turn/AGENTS.md, "The Tool": measured on the real model, both
		// languages). Change its words only against a run like that one.
		return [
			"Quick mode: thinking is off for this turn. Answer directly from what you know when that is enough.",
			"Use a tool only when the person needs a visual reference to recognize, choose or make something, current or verifiable facts, their own data or connections, a pasted link, or a requested file.",
			"When the choice is truly the user's, ask with ask_user instead of putting questions in your text, and call it before writing anything.",
		].join(" ");
	}
	const grounding = effort.grounding.guidance;
	const depthContract =
		profile === "maximum"
			? [
					"Maximum-depth reasoning contract:",
					"- Before answering, deliberately spend extra private reasoning effort on the user's real objective, unstated constraints, edge cases, likely failure modes, and tradeoffs.",
					"- Break the task into subproblems internally, test the strongest candidate answer against alternatives, and resolve contradictions before writing the final response.",
					"- If the request involves code, architecture, research, product choice, study help, planning, or debugging, check assumptions and implementation details more aggressively than a normal turn.",
					"- Do not expose chain-of-thought or scratchpad reasoning. Show only the concise conclusions, key rationale, citations when used, and any uncertainty that matters.",
				]
			: profile === "extended"
				? [
						"Extended-depth reasoning contract:",
						"- Before answering, take an extra private pass over the user's goal, constraints, edge cases, and likely missing details.",
						"- Decompose multi-step work internally and verify that the final answer actually satisfies each important part of the request.",
						"- Do not expose chain-of-thought or scratchpad reasoning. Show only the useful rationale and conclusions.",
					]
				: [
						"Standard-depth reasoning contract:",
						"- Use normal private reasoning. Keep the answer efficient, but still check obvious constraints and avoid unsupported claims.",
					];
	return [
		"Reasoning depth effort profile:",
		`- Applied Normal Chat profile: ${profile}. This does not force web search every turn, and does not make the visible answer longer by itself.`,
		...depthContract,
		grounding === "strict"
			? "- Grounding pressure: strict. If current, external, disputed, high-stakes, or source-backed evidence is needed, use available retrieval and cross-check the answer against returned evidence."
			: grounding === "careful"
				? "- Grounding pressure: careful. Use retrieval when source-backed evidence would materially improve reliability; do not search when the answer is clearly self-contained."
				: grounding === "minimal"
					? "- Grounding pressure: minimal. Keep retrieval conditional; explicit web requests and pasted URLs still require normal grounding."
					: "- Grounding pressure: standard. Use retrieval when the ordinary web/source guidance says it is needed.",
		`- Tool loop budget: the runtime can support up to ${effort.maxToolSteps} tool steps for this profile. Stop early once the answer is grounded enough.`,
	].join("\n");
}

// The one rule for the language of a reply, in every Normal Chat turn's guidance
// (owner decision, 2026-10-13). No code decides the language before the reply:
// the model reads the person's message and chooses under this rule, and what the
// app writes after the reply is in the language the model names for the
// conversation (chat-turn/reply-language.ts).
// It sits in the turn guidance, after the current user message, because that
// placement is where it was measured to be followed. Keep the text in this one
// constant; tests compare it byte for byte (tests/integration/reply-language.test.ts).
export const REPLY_LANGUAGE_RULE = [
	"Reply in the language of the person's latest message, judged by its own words.",
	'If that message has no language of its own (a short "ok", a number, a link, code), keep the language they have been writing in.',
	"If they ask for the reply in a particular language, in this message or in their standing instructions (Your Instructions, Project Instructions), use that.",
	"If they ask for a piece of writing in another language (an email, a translation), write that piece in it and keep your own words in their language.",
	"Nothing else sets the reply language: not who they are (their name, nationality or where they live), not remembered facts (even one about the language they use), documents, files, tool or search results, or your own earlier replies.",
].join("\n");

async function buildEnhancedSystemPrompt(
	promptName: string | undefined,
	params: {
		userId: string;
		displayName?: string | null;
		email?: string | null;
	},
): Promise<string> {
	const basePrompt = getSystemPrompt(promptName);
	const name = params.displayName?.trim();
	// Sessions use the address as a display fallback for unnamed accounts.
	const email = params.email?.trim().toLowerCase();
	const displayName =
		name && (!email || !name.toLowerCase().includes(email)) ? name : null;
	const sections = [
		basePrompt,
		basePrompt ? "" : null,
		displayName
			? [
					"## User Profile",
					"The following account-level display name belongs to the current human user.",
					`Display Name: ${displayName}`,
					"Use it for respectful personalization and direct address when helpful, especially early in a conversation before other memory exists.",
					"Do not infer extra biography, preferences, or private facts from the name.",
				].join("\n")
			: null,
		// Kept to roughly 450 chars per the P2 prompt-diet review outcomes —
		// this section is ALWAYS ON (not gated on the packet actually
		// containing memory/evidence/document sections), so its size feeds
		// every turn's static system-message prefix.
		"## Retrieved Context Discipline",
		"Use retrieved task state, session details, documents, or evidence as supporting context only — never adopt the user's biography, preferences, or traits as your own identity; you remain AlfyAI. Do not restate memory facts in first person unless the user is quoting themselves. Ignore stale, weakly related, or conflicting retrieved material and follow the current user's intent instead of pivoting to old topics uninvited.",
	];

	return sections.filter((value): value is string => value !== null).join("\n");
}

const TURN_GUIDANCE_HEADING = "## Turn Guidance";
// The user pressed the web-search toggle for this turn. Expressed as
// guidance rather than a named tool_choice: vLLM honours a named tool_choice
// through guided JSON decoding, which bypasses the Qwen XML tool format and
// yields a text step of raw arguments instead of a parsed tool call.
const FORCED_WEB_SEARCH_GUIDANCE =
	"Web research was requested for this turn: call research_web first (set readPages when page-level detail is needed), then answer from its results with citations.";

// What a turn can do about pictures and videos, resolved by the caller from
// the install's picture and video servers and the person's own "Pictures and
// videos" switch (chat-turn/shared-normal-chat-model-run-helpers.ts): "offered"
// when it has make_image or make_video, "switched_off" when the person switched
// them off. Absent when the install makes neither, and then the guidance says
// nothing about them.
export type TurnPictureMaking = "offered" | "switched_off";

// A turn that can make pictures or videos makes one only on a clear request, a
// video only when the person asks for one in so many words, and asks first
// otherwise (owner, 2026-11-17). Before it, "show me a lighthouse" was a guess
// (photos searched, or a picture made) and a wish that something in a picture
// would move started a video. It rides the turn guidance after the message,
// where it was measured to be followed: production model, the app's own run,
// made-up prompts in both languages (docs/plans/explicit-generation/results.md).
// Change its words only against a run like that one. ASCII English that names
// no language (ruling 79).
export const PICTURE_REQUEST_GUIDANCE =
	'Pictures and videos: make or change a picture only when the user clearly asks for one. Start a video only when they ask for a video, a clip or an animation in so many words; a wish that something in a picture would move (a flag waving, a person walking) is not one, so ask first. When it is unclear whether they want a picture made, photos found online or just a description ("show me ...", "what would ... look like"), or a picture or a video, ask with ask_user first, with those as the options.';

// The person switched "Pictures and videos" off (Settings > Profile; the read
// is images/picture-making.ts), so this turn has no make_image or make_video.
// Said only to that person's turns, and only when the install could otherwise
// make them: pointed at a switch that changes nothing, a person would be sent
// on a hunt. The path is the English UI's words; the model says it in the
// person's language (ruling 79: ASCII English, no language named).
export const PICTURES_AND_VIDEOS_OFF_GUIDANCE =
	"The user has switched off making pictures and videos (Settings > Profile > Pictures and videos), so you cannot make or change a picture or a video. If they ask for one, say briefly that it is switched off and that they can switch it on there; do not make one another way. Finding pictures online and looking at pictures they send still work.";

// What the model is told the time is. A fact about this minute, so it rides
// the turn guidance and never the cached system prompt. The line IS the clock:
// there is no date or time tool to call, and the sandbox's own clock is UTC,
// so it says so rather than point anywhere else. English whatever the account
// is shown in and naming no language (ruling 79); no input here is a language.
//
// With the person's zone it is their own date, time of day and offset, which
// is what makes "since January" and "last month" mean what they mean to them.
// Without one (nothing stored yet, or a stored name this runtime no longer
// knows) it keeps the server's date, as the line did before there was a zone,
// and says the rest is unknown instead of guessing a time of day.
export function buildTimeContextLine(params: {
	now: Date;
	timeZone?: string | null;
}): string {
	const moment = params.timeZone
		? describeLocalMoment(params.now, params.timeZone)
		: null;
	if (moment) {
		return `[SYSTEM TIME CONTEXT: The person's local date and time is ${moment.date}, ${moment.time} (${params.timeZone}, ${moment.offset}). This line is the current time: use it as your temporal anchor for relative timeframes such as "today", "tomorrow" and "last month", and do not guess or look up the time anywhere else.]`;
	}
	const serverDate = params.now.toLocaleDateString("en-US", {
		weekday: "long",
		year: "numeric",
		month: "long",
		day: "numeric",
	});
	return `[SYSTEM TIME CONTEXT: Today is ${serverDate} by the server's clock. The person's time zone is unknown, so their own date may differ near midnight and their time of day is unknown. This line is the current date: use it as your temporal anchor for relative timeframes, and do not guess the time of day.]`;
}

// Per-turn guidance that used to sit in the system message. It is appended
// to the user packet (see prepareOutboundChatContext) so the system message
// plus tool catalogue stays a stable, cacheable prefix across turns.
export function buildTurnGuidance(params: {
	canvasSelection?: import("$lib/shared/artifacts/canvas").CanvasSelection;
	// The moment the time line reads (default: now). A turn builds its guidance
	// more than once (automatic compression measures it, the prepared context
	// returns it) and hands every build the same reading.
	now?: Date;
	// The person's stored IANA zone, resolved by the caller (see
	// PrepareOutboundChatContextParams.timeZone). Null or unknown: see
	// buildTimeContextLine.
	timeZone?: string | null;
	reasoningDepthEffort?: ReasoningDepthEffort;
	skipDefaultRuntimeGuidance?: boolean;
	forceWebSearch?: boolean;
	// The compact "## Skills available" catalogue line for every skill
	// enabled for this user (system packs + their own) — one line per skill,
	// so the model can call `use_skill` when the request matches one. Varies
	// per user/turn, so it belongs here, not in the (byte-identical) system
	// prompt. See skills/prompt-context.ts's buildSkillCatalogueBlock.
	skillCatalogueBlock?: string | null;
	// The model-facing rules for DRAFTING a new skill (the
	// `<skill_control_v1>` envelope the draft card is parsed from) — resolved
	// by the caller beside skillCatalogueBlock and gated on the same composer
	// registry flag, because the card's Save button is gated on it too. Also
	// per-turn guidance, never the cached system prompt.
	skillDraftGuidance?: string | null;
	// An explicit `$` composer selection's full instructions, forced into
	// this turn only (see chat-turn/types.ts's AppliedSkillContext) — the
	// exact same envelope text the `use_skill` tool would return for the
	// same skill.
	pendingSkillInstructions?: string | null;
	// The "## In this chat" catalogue of artifacts (Document/App/Canvas/
	// Slides/File) this conversation has already made — resolved by the
	// caller (artifacts/catalogue.ts's resolveArtifactCatalogueBlock, since
	// it needs a DB read) and rendered here like skillCatalogueBlock. It is a
	// fact about the conversation, not a decision about which guidance
	// applies, so it is identical for every message in the same conversation
	// state and safe to append after the user message rather than splice into
	// the cached system prompt. The RULES for choosing a type live on
	// create_artifact's own description (ADR-0055), never here.
	artifactCatalogueBlock?: string | null;
	// What the model is told about the pictures of this message: that it cannot
	// see them, or which ones the per-turn limit left out
	// (vision/turn-images.ts's buildTurnImageGuidance). A fact about this
	// message, so it rides here and not in the cached system prompt.
	imageGuidance?: readonly string[];
	// What this turn can do about pictures and videos (TurnPictureMaking):
	// offered, it gets PICTURE_REQUEST_GUIDANCE; switched off by the person,
	// PICTURES_AND_VIDEOS_OFF_GUIDANCE. A fact about this person and install,
	// never in the cached system prompt.
	pictureMaking?: TurnPictureMaking;
}): string {
	if (params.skipDefaultRuntimeGuidance) return "";
	const sections = [
		buildTimeContextLine({
			now: params.now ?? new Date(),
			timeZone: params.timeZone,
		}),
		REPLY_LANGUAGE_RULE,
		...(params.canvasSelection
			? [
					`The user selected this board and these block IDs (an empty list means the whole board): ${JSON.stringify(params.canvasSelection)}.`,
				]
			: []),
		...(params.reasoningDepthEffort
			? [buildReasoningDepthEffortGuard(params.reasoningDepthEffort)]
			: []),
		...(params.forceWebSearch ? [FORCED_WEB_SEARCH_GUIDANCE] : []),
		...(params.imageGuidance ?? []),
		...(params.pictureMaking === "offered"
			? [PICTURE_REQUEST_GUIDANCE]
			: params.pictureMaking === "switched_off"
				? [PICTURES_AND_VIDEOS_OFF_GUIDANCE]
				: []),
		...(params.artifactCatalogueBlock?.trim()
			? [params.artifactCatalogueBlock.trim()]
			: []),
		...(params.skillCatalogueBlock?.trim()
			? [params.skillCatalogueBlock.trim()]
			: []),
		...(params.skillDraftGuidance?.trim()
			? [params.skillDraftGuidance.trim()]
			: []),
		...(params.pendingSkillInstructions?.trim()
			? [params.pendingSkillInstructions.trim()]
			: []),
	];
	return `${TURN_GUIDANCE_HEADING}\n${sections.join("\n\n")}`;
}

// Appended after the current user message: last in the prompt, where the
// language and depth instructions are followed most reliably, and outside
// everything the prefix cache can reuse.
export function appendTurnGuidance(
	inputValue: string,
	turnGuidance: string | undefined,
): string {
	if (!turnGuidance?.trim()) return inputValue;
	return `${inputValue.trimEnd()}\n\n${turnGuidance.trim()}`;
}

export function resolveProviderPromptContextLimits(provider: {
	modelName?: string | null;
	maxModelContext: number | null;
	compactionUiThreshold?: number | null;
	targetConstructedContext?: number | null;
}): PromptContextLimits {
	const budget = deriveModelContextBudget({
		maxModelContext:
			provider.maxModelContext ??
			inferModelContextWindow(provider.modelName) ??
			UNKNOWN_PROVIDER_MAX_MODEL_CONTEXT_FALLBACK,
		compactionUiThreshold: provider.compactionUiThreshold,
		targetConstructedContext: provider.targetConstructedContext,
	});
	return {
		maxModelContext: budget.maxModelContext,
		compactionUiThreshold: budget.compactionUiThreshold,
		targetConstructedContext: budget.targetConstructedContext,
	};
}

/**
 * Single source of truth for a turn's prompt-context limits (the model's real
 * context window plus the compaction threshold/target derived from it).
 *
 * Precedence: explicit `contextLimits` (already resolved upstream, e.g. a
 * reasoning-depth adjusted budget) > provider-model limits derived from the
 * provider row (`provider:*` model ids with a provider) > the built-in
 * model1/model2 runtime config.
 */
export function resolvePromptContextLimits(params: {
	modelId: ModelId | string | undefined;
	runtimeConfig: RuntimeConfig;
	contextLimits?: PromptContextLimits | null;
	provider?: {
		modelName?: string | null;
		maxModelContext?: number | null;
		compactionUiThreshold?: number | null;
		targetConstructedContext?: number | null;
	} | null;
}): PromptContextLimits {
	if (params.contextLimits) {
		return params.contextLimits;
	}

	const { modelId, runtimeConfig } = params;
	if (
		params.provider &&
		modelId !== undefined &&
		modelId !== "model1" &&
		modelId !== "model2"
	) {
		return resolveProviderPromptContextLimits({
			modelName: params.provider.modelName,
			maxModelContext: params.provider.maxModelContext ?? null,
			compactionUiThreshold: params.provider.compactionUiThreshold,
			targetConstructedContext: params.provider.targetConstructedContext,
		});
	}

	if (modelId === "model2") {
		return {
			maxModelContext: runtimeConfig.model2MaxModelContext,
			compactionUiThreshold: runtimeConfig.model2CompactionUiThreshold,
			targetConstructedContext: runtimeConfig.model2TargetConstructedContext,
		};
	}

	return {
		maxModelContext: runtimeConfig.model1MaxModelContext,
		compactionUiThreshold: runtimeConfig.model1CompactionUiThreshold,
		targetConstructedContext: runtimeConfig.model1TargetConstructedContext,
	};
}

function estimateOutboundPromptTokens(text: string): number {
	return Math.ceil(
		estimateTokenCount(text) * NORMAL_CHAT_PROMPT_TOKEN_SAFETY_FACTOR,
	);
}

// Rough per-tool cost of a JSON tool schema (name + description + parameter
// schema) as serialized into the prompt by the provider. Tool schemas are
// not part of the outbound text, so they can only be estimated here.
export const NORMAL_CHAT_TOOL_SCHEMA_OVERHEAD_TOKENS_PER_TOOL = 250;

/**
 * Best-effort estimate of the full prompt a provider receives for a turn:
 * system prompt + the assembled user-message packet (with the same outbound
 * safety factor the budgeting uses) + a per-tool schema overhead. Used for
 * the context usage ring only when the provider did not report input
 * tokens.
 */
export function estimateOutboundPromptTokenTotal(params: {
	systemPrompt: string;
	inputValue: string;
	toolCount?: number;
}): number {
	const toolCount = Math.max(0, Math.floor(params.toolCount ?? 0));
	return (
		estimateOutboundPromptTokens(params.systemPrompt) +
		estimateOutboundPromptTokens(params.inputValue) +
		toolCount * NORMAL_CHAT_TOOL_SCHEMA_OVERHEAD_TOKENS_PER_TOOL
	);
}

function resolveNormalChatPromptOverheadReserve(
	maxModelContext: number,
): number {
	return Math.max(
		NORMAL_CHAT_PROMPT_OVERHEAD_RESERVE_TOKENS,
		Math.min(
			NORMAL_CHAT_PROMPT_MAX_OVERHEAD_RESERVE_TOKENS,
			Math.floor(maxModelContext * NORMAL_CHAT_PROMPT_OVERHEAD_RESERVE_RATIO),
		),
	);
}

function extractCurrentMessageSection(
	inputValue: string,
	message: string,
): { contextPrefix: string; currentMessageSection: string } {
	const markerIndex = inputValue.lastIndexOf(CURRENT_USER_MESSAGE_MARKER);
	if (markerIndex >= 0) {
		return {
			contextPrefix: inputValue.slice(0, markerIndex).trim(),
			currentMessageSection: inputValue.slice(markerIndex).trim(),
		};
	}

	return {
		contextPrefix: "",
		currentMessageSection: message.trim()
			? `${CURRENT_USER_MESSAGE_MARKER}${message.trim()}`
			: inputValue.trim(),
	};
}

function insertContextBeforeCurrentMessage(
	inputValue: string,
	message: string,
	contextSection: string,
): string {
	const { contextPrefix, currentMessageSection } = extractCurrentMessageSection(
		inputValue,
		message,
	);
	return [contextPrefix, contextSection, currentMessageSection]
		.filter((part) => part.trim())
		.join("\n\n");
}

type WebPrefetchResult = {
	inputValue: string;
	prefetchedToolCalls: ToolCallEntry[];
	prefetchedToolMessages: ModelMessage[];
	retrievedResult: GroundedWebResult | null;
};

function emptyWebPrefetchResult(inputValue: string): WebPrefetchResult {
	return {
		inputValue,
		prefetchedToolCalls: [],
		prefetchedToolMessages: [],
		retrievedResult: null,
	};
}

// Server-side pasted-URL prefetch: when the latest user message contains a
// direct http(s) URL, fetch it via Parallel Extract BEFORE the model runs and
// hand the model a completed fetch_url exchange instead of leaving it to call
// the tool itself (which re-does the same fetch and burns a tool-call round
// trip). Forced web search (`forceWebSearch`) is handled separately, as a
// turn-guidance line (see FORCED_WEB_SEARCH_GUIDANCE) rather than a prefetch
// or a named tool_choice, so a forced-search turn always uses the model's own
// (possibly refined) query rather than the raw pasted message.
async function maybePrefetchWebSearch(params: {
	inputValue: string;
	message: string;
	sessionId: string;
	modelId: ModelId | string | undefined;
	historyToolMessages?: "native" | "flatten";
	prefetchToolMessages?: "native" | "flatten";
}): Promise<WebPrefetchResult> {
	const pastedUrls = containsDirectHttpUrl(params.message)
		? extractPastedUrls(params.message)
		: [];
	if (pastedUrls.length === 0) {
		return emptyWebPrefetchResult(params.inputValue);
	}

	// Pre-gate on Parallel being configured, mirroring the index.ts tool gate:
	// without an API key every Parallel call 401s, so skip issuing a doomed
	// request (and starting a timer) and degrade to no prefetched context.
	if (!getConfig().parallelApiKey?.trim()) {
		return emptyWebPrefetchResult(params.inputValue);
	}

	// Bound the prefetch: create a signal that fires after PREFETCH_TIMEOUT_MS and
	// thread it into the Parallel client via deps.signal (the client forwards it
	// into fetch), so a timeout TRULY aborts the underlying request rather than
	// leaving it running detached. On abort the awaited call rejects and the
	// catch below degrades gracefully. The timer is unref'd so it never keeps the
	// process alive, and cleared in the finally so a fast call leaves no dangling
	// timer.
	const abortController = new AbortController();
	const prefetchTimeout = setTimeout(() => {
		abortController.abort();
	}, PREFETCH_TIMEOUT_MS);
	prefetchTimeout.unref?.();
	try {
		const deps = {
			fetch,
			config: {
				parallelApiKey: getConfig().parallelApiKey,
				parallelBaseUrl: getConfig().parallelBaseUrl,
			},
			signal: abortController.signal,
		};
		const {
			buildGroundedWebModelPayload,
			createGroundedWebCandidates,
			createGroundedWebMetadata,
			summarizeGroundedWebResult,
		} = await import("./web-grounding");
		const { compactModelPayload, reasonMetadata } = await import(
			"./normal-chat-tools/shared"
		);
		const { fetchUrlViaParallel } = await import("./parallel-search/fetch-url");
		// Size the fetched-page brief to the selected model's context window the
		// same way the fetch_url tool does, instead of the flat 60k default.
		const maxCharsTotal = resolveFetchContentCharCap(
			await resolveModelContextTokens(params.modelId),
		);
		const result: GroundedWebResult = await fetchUrlViaParallel(
			{ urls: pastedUrls },
			deps,
			{ maxCharsTotal },
		);
		// Populate the fetch_url tool's per-conversation result cache
		// (tool-result-cache.ts) with this prefetch's result, keyed the SAME
		// way the real fetch_url tool call normalizes its input
		// (sanitizeFetchUrlInput) — so if the model goes on to call fetch_url
		// itself for the same URL(s) this turn (or a later one), it's served
		// from cache instead of paying and waiting for Parallel twice.
		// `params.sessionId` IS the conversationId here (see
		// prepareOutboundChatContext's caller, which passes conversationId as
		// sessionId). This is write-only: the prefetch itself always fetches
		// fresh (it never reads this cache), so its own maxCharsTotal
		// sizing — done once, right above — always reflects THIS turn's model.
		// Only a result that actually carries a page is cached, matching the
		// fetch_url tool's own guard: Parallel reports a per-URL extract
		// failure in the response body rather than throwing, and pinning that
		// soft failure would leave the model unable to retry the URL.
		if (result.sources.length > 0) {
			setCachedToolResult(
				buildToolResultCacheKey({
					conversationId: params.sessionId,
					toolName: "fetch_url",
					input: sanitizeFetchUrlInput({ urls: pastedUrls }),
				}),
				result,
			);
		}
		const sourceCandidates = createGroundedWebCandidates(result);
		const metadata = {
			...createGroundedWebMetadata(result),
			serverPrefetched: true,
			prefetchReason: "pasted_url" as const,
			// Why no page could be read, when the Extract API said: the call's
			// row says it in words, the same as for the model's own fetch_url.
			...(result.readFailure
				? reasonMetadata("fetch_url", result.readFailure)
				: {}),
		};
		const toolCallId = `server-prefetch:fetch_url:${Date.now().toString(36)}`;
		const toolCallEntry: ToolCallEntry = {
			callId: toolCallId,
			name: "fetch_url",
			input: { urls: pastedUrls },
			status: "done",
			outputSummary: summarizeGroundedWebResult(result),
			sourceType: "web",
			candidates: sourceCandidates,
			metadata,
		};

		// App-generated prefetch has no model reasoning. Providers requiring it
		// on assistant tool calls get retrieved evidence in the user packet.
		if (
			(params.prefetchToolMessages ?? params.historyToolMessages) === "flatten"
		) {
			const webContext = [
				"## Current Web Research",
				"Server-prefetched page content for the pasted URL; use it as retrieved evidence.",
				result.answerBrief.markdown,
			].join("\n\n");
			return {
				inputValue: insertContextBeforeCurrentMessage(
					params.inputValue,
					params.message,
					webContext,
				),
				prefetchedToolCalls: [toolCallEntry],
				prefetchedToolMessages: [],
				retrievedResult: result,
			};
		}

		// Native mode: hand the model a completed fetch_url tool-call/result
		// exchange — the SAME compact payload the real fetch_url tool would
		// have returned (buildGroundedWebModelPayload + compactModelPayload,
		// mirrored from normal-chat-tools/index.ts's fetch_url execute path) —
		// instead of splicing text. The model then sees a structural signal
		// that the fetch already happened and has no reason to call fetch_url
		// again for the same URL(s).
		const modelPayload = compactModelPayload(
			buildGroundedWebModelPayload(result, {
				maxMarkdownChars: maxCharsTotal,
				name: "fetch_url",
			}),
		);
		const prefetchedToolMessages: ModelMessage[] = [
			{
				role: "assistant",
				content: [
					{
						type: "tool-call",
						toolCallId,
						toolName: "fetch_url",
						input: { urls: pastedUrls },
					},
				],
			},
			{
				role: "tool",
				content: [
					{
						type: "tool-result",
						toolCallId,
						toolName: "fetch_url",
						output: { type: "json", value: modelPayload },
					},
				],
			},
		];

		return {
			inputValue: params.inputValue,
			prefetchedToolCalls: [toolCallEntry],
			prefetchedToolMessages,
			retrievedResult: result,
		};
	} catch (error) {
		console.warn(`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Web prefetch failed`, {
			sessionId: params.sessionId,
			modelId: params.modelId ?? "model1",
			prefetchReason: "pasted_url",
			error: error instanceof Error ? error.message : String(error),
		});
		return emptyWebPrefetchResult(params.inputValue);
	} finally {
		clearTimeout(prefetchTimeout);
	}
}

function resolveOutputTokenBudget(params: {
	maxTokens?: number | null;
	contextLimits: PromptContextLimits;
	systemPrompt: string;
	currentMessageSection: string;
	// The pictures of the current message are part of what it costs.
	imageTokens?: number;
}): OutputTokenBudget {
	const systemTokens = estimateOutboundPromptTokens(params.systemPrompt);
	const currentMessageTokens =
		estimateOutboundPromptTokens(params.currentMessageSection) +
		(params.imageTokens ?? 0);
	const overheadReserveTokens = resolveNormalChatPromptOverheadReserve(
		params.contextLimits.maxModelContext,
	);
	const budget = deriveModelContextBudget({
		maxModelContext: params.contextLimits.maxModelContext,
		targetConstructedContext: params.contextLimits.targetConstructedContext,
		compactionUiThreshold: params.contextLimits.compactionUiThreshold,
		maxTokens: params.maxTokens,
		systemPromptTokens: systemTokens,
		currentMessageTokens,
		overheadReserveTokens,
	});
	return {
		configuredMaxTokens: budget.configuredMaxTokens,
		effectiveMaxTokens: budget.effectiveMaxTokens,
		outputReserve: budget.outputReserve,
		outputReserveClamped: budget.outputReserveClamped,
	};
}

function applyOutboundPromptBudget(params: {
	inputValue: string;
	message: string;
	systemPrompt: string;
	contextLimits: PromptContextLimits;
	maxTokens?: number | null;
	sessionId: string;
	modelId: ModelId | string | undefined;
	modelName: string;
	providerId?: string | null;
	automaticCompression?: AutomaticContextCompressionResult | null;
	// What the pictures of the current message cost, sent beside this text: the
	// text gives up that much of the prompt budget.
	imageTokens?: number;
}): { inputValue: string; outputTokenBudget: OutputTokenBudget } {
	const imageTokens = params.imageTokens ?? 0;
	const { contextPrefix, currentMessageSection } = extractCurrentMessageSection(
		params.inputValue,
		params.message,
	);
	const outputTokenBudget = resolveOutputTokenBudget({
		maxTokens: params.maxTokens,
		contextLimits: params.contextLimits,
		systemPrompt: params.systemPrompt,
		currentMessageSection,
		imageTokens,
	});
	const outputReserve = outputTokenBudget.outputReserve;
	const promptOverheadReserve = resolveNormalChatPromptOverheadReserve(
		params.contextLimits.maxModelContext,
	);
	const configuredPromptBudget = Math.min(
		params.contextLimits.targetConstructedContext,
		Math.max(
			1,
			params.contextLimits.maxModelContext -
				outputReserve -
				promptOverheadReserve,
		),
	);
	const systemTokens = estimateOutboundPromptTokens(params.systemPrompt);
	const inputTokenBudget = configuredPromptBudget - systemTokens - imageTokens;
	const safeInputTokenBudget = Math.max(
		1,
		Math.floor(inputTokenBudget / NORMAL_CHAT_PROMPT_TOKEN_SAFETY_FACTOR),
	);
	const currentInputTokens = estimateTokenCount(params.inputValue);
	const safeCurrentInputTokens = estimateOutboundPromptTokens(
		params.inputValue,
	);
	if (
		outputTokenBudget.outputReserveClamped &&
		getConfig().contextDiagnosticsDebug
	) {
		console.warn(`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Output token cap clamped`, {
			sessionId: params.sessionId,
			modelId: params.modelId ?? "model1",
			providerId: params.providerId ?? null,
			modelName: params.modelName,
			maxModelContext: params.contextLimits.maxModelContext,
			targetConstructedContext: params.contextLimits.targetConstructedContext,
			configuredMaxTokens: outputTokenBudget.configuredMaxTokens,
			effectiveMaxTokens: outputTokenBudget.effectiveMaxTokens,
			outputReserve: outputTokenBudget.outputReserve,
			promptOverheadReserve,
			tokenSafetyFactor: NORMAL_CHAT_PROMPT_TOKEN_SAFETY_FACTOR,
			outputReserveClamped: true,
		});
	}

	if (inputTokenBudget > 0 && safeCurrentInputTokens <= inputTokenBudget) {
		return { inputValue: params.inputValue, outputTokenBudget };
	}

	const currentMessageTokens = estimateTokenCount(currentMessageSection);
	const contextBudget = Math.max(
		0,
		safeInputTokenBudget - currentMessageTokens - 16,
	);
	const compactedContext = contextPrefix
		? truncateToTokenBudget(contextPrefix, contextBudget)
		: "";
	const budgetedInputValue = [compactedContext, currentMessageSection]
		.filter((part) => part.trim())
		.join("\n\n");
	const finalInputValue =
		inputTokenBudget > 0
			? truncateToTokenBudget(budgetedInputValue, safeInputTokenBudget)
			: currentMessageSection;

	if (getConfig().contextDiagnosticsDebug) {
		console.warn(
			`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Outbound prompt budget applied`,
			{
				sessionId: params.sessionId,
				modelId: params.modelId ?? "model1",
				providerId: params.providerId ?? null,
				modelName: params.modelName,
				maxModelContext: params.contextLimits.maxModelContext,
				compactionUiThreshold: params.contextLimits.compactionUiThreshold,
				targetConstructedContext: params.contextLimits.targetConstructedContext,
				configuredPromptBudget,
				systemTokens,
				imageTokens,
				promptOverheadReserve,
				tokenSafetyFactor: NORMAL_CHAT_PROMPT_TOKEN_SAFETY_FACTOR,
				outputReserve,
				configuredMaxTokens: outputTokenBudget.configuredMaxTokens,
				effectiveMaxTokens: outputTokenBudget.effectiveMaxTokens,
				outputReserveClamped: outputTokenBudget.outputReserveClamped,
				inputTokenBudget,
				safeInputTokenBudget,
				beforeInputTokens: currentInputTokens,
				beforeInputTokensWithSafety: safeCurrentInputTokens,
				afterInputTokens: estimateTokenCount(finalInputValue),
				afterInputTokensWithSafety:
					estimateOutboundPromptTokens(finalInputValue),
				automaticCompressionOutcome:
					params.automaticCompression?.outcome ?? "untracked",
				fallbackAfterAutomaticCompression:
					params.automaticCompression?.outcome ?? "untracked",
				automaticCompressionAttempted:
					params.automaticCompression?.attempted ?? false,
				automaticCompressionReason:
					params.automaticCompression?.reason ?? "legacy_budget_guard",
			},
		);
	}

	return { inputValue: finalInputValue, outputTokenBudget };
}

function estimateOutboundPromptFit(params: {
	inputValue: string;
	message: string;
	systemPrompt: string;
	contextLimits: PromptContextLimits;
	maxTokens?: number | null;
	// Sent alongside the packet: prior turns as native messages before it and
	// the per-turn guidance appended to it (appendTurnGuidance). Both count
	// against the same prompt budget as the packet itself, and so do the
	// pictures of the current message.
	historyMessages?: ModelMessage[];
	turnGuidance?: string;
	imageTokens?: number;
}) {
	const { currentMessageSection } = extractCurrentMessageSection(
		params.inputValue,
		params.message,
	);
	const outputTokenBudget = resolveOutputTokenBudget({
		maxTokens: params.maxTokens,
		contextLimits: params.contextLimits,
		systemPrompt: params.systemPrompt,
		currentMessageSection,
		imageTokens: params.imageTokens,
	});
	const promptOverheadReserve = resolveNormalChatPromptOverheadReserve(
		params.contextLimits.maxModelContext,
	);
	const configuredPromptBudget = Math.min(
		params.contextLimits.targetConstructedContext,
		Math.max(
			1,
			params.contextLimits.maxModelContext -
				outputTokenBudget.outputReserve -
				promptOverheadReserve,
		),
	);
	const systemTokens = estimateOutboundPromptTokens(params.systemPrompt);
	const inputTokenBudget = configuredPromptBudget - systemTokens;
	const historyTokens = Math.ceil(
		estimateHistoryMessagesTokens(
			params.historyMessages ?? [],
			estimateTokenCount,
		) * NORMAL_CHAT_PROMPT_TOKEN_SAFETY_FACTOR,
	);
	const safeInputTokens =
		estimateOutboundPromptTokens(params.inputValue) +
		estimateOutboundPromptTokens(params.turnGuidance ?? "") +
		historyTokens +
		(params.imageTokens ?? 0);
	return {
		overBudget: inputTokenBudget <= 0 || safeInputTokens > inputTokenBudget,
		inputTokenBudget,
		safeInputTokens,
		historyTokens,
		configuredPromptBudget,
		systemTokens,
		outputReserve: outputTokenBudget.outputReserve,
		promptOverheadReserve,
	};
}

function automaticCompressionResult(
	input: Omit<AutomaticContextCompressionResult, "context"> & {
		context?: ConstructedContextResult | null;
	},
): AutomaticContextCompressionResult {
	return {
		context: input.context ?? null,
		outcome: input.outcome,
		reason: input.reason,
		attempted: input.attempted,
		trigger: input.trigger,
		beforeInputTokensWithSafety: input.beforeInputTokensWithSafety,
		historyTokensWithSafety: input.historyTokensWithSafety,
		omittedHistoryTurnCount: input.omittedHistoryTurnCount,
		sourceMessageCount: input.sourceMessageCount,
		snapshotId: input.snapshotId,
	};
}

// Automatic compression leaves the newest turns raw so the reply that
// follows a compression still sees the exchange it most likely refers to
// verbatim (context selection replays every message after the snapshot
// boundary as native history). At most this many turns, and only while they
// fit a quarter of the session history budget: a tail that alone would crowd
// the history window is compressed with the rest.
const AUTOMATIC_COMPRESSION_RAW_TAIL_MAX_TURNS = 2;
const AUTOMATIC_COMPRESSION_RAW_TAIL_HISTORY_RATIO = 0.25;
// An over-budget prompt is compressed only once the native history is at
// least twice the raw-tail allowance, so every compression removes at least
// as much history as it keeps raw, and a prompt whose packet alone is over
// budget does not re-compress one small turn on every turn.
const AUTOMATIC_COMPRESSION_MIN_HISTORY_RATIO =
	AUTOMATIC_COMPRESSION_RAW_TAIL_HISTORY_RATIO * 2;

function automaticCompressionSessionHistoryBudget(
	contextLimits: PromptContextLimits,
): number {
	return deriveSessionHistoryBudget({
		contextBudget: {
			targetConstructedContext: contextLimits.targetConstructedContext,
		},
	}).totalBudget;
}

function automaticCompressionMinHistoryTokens(
	contextLimits: PromptContextLimits,
): number {
	return Math.floor(
		automaticCompressionSessionHistoryBudget(contextLimits) *
			AUTOMATIC_COMPRESSION_MIN_HISTORY_RATIO,
	);
}

// The compression call runs before the model call of the turn that
// triggered it, so it is bounded: past this deadline (or when the user stops
// the turn) the in-flight control call is aborted, remaining validation
// retries fail fast, the attempt is recorded as failed and the turn goes on
// with its budgeted context. One full attempt (prefill plus up to 8,192
// output tokens on the local model) fits.
const AUTOMATIC_COMPRESSION_DEADLINE_MS = 90_000;
// A failed automatic attempt is not retried until at least this many new
// messages (two turns) have become compressible, so a conversation the
// control model cannot summarize does not pay a failing control call on
// every turn.
const AUTOMATIC_COMPRESSION_RETRY_AFTER_MESSAGES = 4;
// A "running" automatic attempt younger than this is treated as in flight
// (a concurrent turn of the same conversation); an older one was abandoned
// by a crashed process and is ignored.
const AUTOMATIC_COMPRESSION_IN_FLIGHT_WINDOW_MS =
	2 * AUTOMATIC_COMPRESSION_DEADLINE_MS;

function withAutomaticCompressionDeadline(
	sender: ContextCompressionControlSender,
	signal: AbortSignal,
): ContextCompressionControlSender {
	return (message, modelId, options) => {
		if (signal.aborted) {
			return Promise.reject(
				signal.reason instanceof Error
					? signal.reason
					: new Error("Automatic context compression was aborted."),
			);
		}
		return sender(message, modelId, {
			...options,
			signal: options.signal
				? AbortSignal.any([options.signal, signal])
				: signal,
		});
	};
}

type AutomaticCompressionAttempt = {
	trigger: string;
	status: string;
	sourceEndMessageSequence: number;
	updatedAt: Date;
};

// Why an automatic attempt must not start now, or null when it may.
function automaticCompressionBackoffReason(params: {
	attempts: AutomaticCompressionAttempt[];
	priorSnapshotEndSequence: number;
	compressEndSequence: number;
	now: number;
}): string | null {
	const sinceSnapshot = params.attempts.filter(
		(attempt) =>
			attempt.trigger === "automatic" &&
			attempt.sourceEndMessageSequence > params.priorSnapshotEndSequence,
	);
	if (
		sinceSnapshot.some(
			(attempt) =>
				attempt.status === "running" &&
				params.now - attempt.updatedAt.getTime() <
					AUTOMATIC_COMPRESSION_IN_FLIGHT_WINDOW_MS,
		)
	) {
		return "automatic_compression_in_progress";
	}
	const lastFailedEnd = Math.max(
		0,
		...sinceSnapshot
			.filter((attempt) => attempt.status === "failed")
			.map((attempt) => attempt.sourceEndMessageSequence),
	);
	if (
		lastFailedEnd > 0 &&
		params.compressEndSequence - lastFailedEnd <
			AUTOMATIC_COMPRESSION_RETRY_AFTER_MESSAGES
	) {
		return "recent_automatic_compression_failed";
	}
	return null;
}

type AutomaticCompressionSourceMessage = {
	role: string;
	content: string;
};

function splitAutomaticCompressionSource<
	T extends AutomaticCompressionSourceMessage,
>(
	messages: T[],
	contextLimits: PromptContextLimits,
): { compress: T[]; rawTail: T[] } {
	const tailTokenBudget = Math.floor(
		automaticCompressionSessionHistoryBudget(contextLimits) *
			AUTOMATIC_COMPRESSION_RAW_TAIL_HISTORY_RATIO,
	);
	let tailStart = messages.length;
	let tailTokens = 0;
	let tailTurns = 0;
	while (
		tailStart > 0 &&
		tailTurns < AUTOMATIC_COMPRESSION_RAW_TAIL_MAX_TURNS
	) {
		// A turn starts at a user message; walk back to the start of the
		// newest turn not yet in the tail.
		let turnStart = tailStart - 1;
		while (turnStart > 0 && messages[turnStart]?.role !== "user") {
			turnStart -= 1;
		}
		const turnTokens = messages
			.slice(turnStart, tailStart)
			.reduce((sum, message) => sum + estimateTokenCount(message.content), 0);
		if (tailTokens + turnTokens > tailTokenBudget) break;
		tailTokens += turnTokens;
		tailTurns += 1;
		tailStart = turnStart;
	}
	return {
		compress: messages.slice(0, tailStart),
		rawTail: messages.slice(tailStart),
	};
}

// One automatic compression call summarizes at most one constructed
// context's worth of source (a prefill the model already handles on an
// ordinary turn), and never more than fits the model window (the same model
// runs it) next to the prior snapshot and instructions (the window
// headroom) and the control call's 8,192 output tokens including reasoning
// (context-compression.ts). A backlog larger than that — a long conversation
// compressed for the first time, or a history that grew past several
// windows — is compressed oldest-first in turn-aligned chunks, one per
// turn, each chained onto the previous snapshot.
const AUTOMATIC_COMPRESSION_CHUNK_WINDOW_HEADROOM_RATIO = 0.9;
const AUTOMATIC_COMPRESSION_CHUNK_OUTPUT_RESERVE_TOKENS = 8_192;
// The control model echoes every summarized message id back as source
// coverage; ~20 tokens per id keeps a full chunk's echo well inside the
// output budget.
const AUTOMATIC_COMPRESSION_CHUNK_MAX_MESSAGES = 120;

function estimateAutomaticCompressionSourceTokens(
	message: AutomaticCompressionSourceMessage & { toolCalls?: unknown },
): number {
	const digests = storedToolCallDigests(message.toolCalls);
	return (
		estimateTokenCount(message.content) +
		(digests ? estimateTokenCount(JSON.stringify(digests)) : 0)
	);
}

function boundAutomaticCompressionChunk<
	T extends AutomaticCompressionSourceMessage & { toolCalls?: unknown },
>(messages: T[], contextLimits: PromptContextLimits): T[] {
	const windowTokens = Math.floor(
		(contextLimits.maxModelContext *
			AUTOMATIC_COMPRESSION_CHUNK_WINDOW_HEADROOM_RATIO -
			AUTOMATIC_COMPRESSION_CHUNK_OUTPUT_RESERVE_TOKENS) /
			NORMAL_CHAT_PROMPT_TOKEN_SAFETY_FACTOR,
	);
	const maxTokens = Math.max(
		1,
		Math.min(contextLimits.targetConstructedContext, windowTokens),
	);
	let end = 0;
	let tokens = 0;
	while (end < messages.length) {
		// A turn runs from a user message up to (not including) the next one.
		let turnEnd = end + 1;
		while (turnEnd < messages.length && messages[turnEnd]?.role !== "user") {
			turnEnd += 1;
		}
		const turnTokens = messages
			.slice(end, turnEnd)
			.reduce(
				(sum, message) =>
					sum + estimateAutomaticCompressionSourceTokens(message),
				0,
			);
		if (
			end > 0 &&
			(tokens + turnTokens > maxTokens ||
				turnEnd > AUTOMATIC_COMPRESSION_CHUNK_MAX_MESSAGES)
		) {
			break;
		}
		tokens += turnTokens;
		end = turnEnd;
		if (tokens > maxTokens) break;
	}
	const chunk = messages.slice(0, end);
	if (tokens <= maxTokens) return chunk;
	// The oldest turn alone is larger than a chunk (a pasted log, a huge
	// answer). Its messages are still covered by the snapshot; the summary is
	// written from their clipped text rather than failing on every attempt.
	const perMessageTokens = Math.max(1, Math.floor(maxTokens / chunk.length));
	return chunk.map((message) =>
		estimateAutomaticCompressionSourceTokens(message) > perMessageTokens
			? {
					...message,
					content: truncateToTokenBudget(message.content, perMessageTokens),
				}
			: message,
	);
}

async function maybeRunAutomaticContextCompression(params: {
	user: AuthenticatedPromptUser | undefined;
	sessionId: string;
	message: string;
	modelId: ModelId;
	modelConfig: NormalChatContextModelConfig;
	contextLimits: PromptContextLimits;
	inputValue: string;
	historyMessages?: ModelMessage[];
	historyWindow?: ConstructedContextResult["historyWindow"];
	turnGuidance?: string;
	imageTokens?: number;
	systemPrompt: string;
	constructedContextParams: ConstructedContextTurnParams | null;
	controlMessageSender?: ContextCompressionControlSender;
	reuseFromContext?: ConstructedContextReuseData;
	signal?: AbortSignal;
}): Promise<AutomaticContextCompressionResult> {
	if (!params.user?.id || !params.constructedContextParams) {
		return automaticCompressionResult({
			outcome: "not_possible",
			reason: "missing_user",
			attempted: false,
		});
	}

	if (!params.controlMessageSender) {
		return automaticCompressionResult({
			outcome: "not_possible",
			reason: "missing_control_message_sender",
			attempted: false,
		});
	}

	const fit = estimateOutboundPromptFit({
		inputValue: params.inputValue,
		message: params.message,
		systemPrompt: params.systemPrompt,
		contextLimits: params.contextLimits,
		maxTokens: params.modelConfig.maxTokens,
		historyMessages: params.historyMessages,
		turnGuidance: params.turnGuidance,
		imageTokens: params.imageTokens,
	});
	const omittedHistoryTurnCount = params.historyWindow?.omittedTurnCount ?? 0;
	const trigger: AutomaticContextCompressionTrigger | null =
		omittedHistoryTurnCount > 0
			? "history_window_trimmed"
			: fit.overBudget
				? "prompt_over_budget"
				: null;
	const measurement = {
		beforeInputTokensWithSafety: fit.safeInputTokens,
		historyTokensWithSafety: fit.historyTokens,
		omittedHistoryTurnCount,
	};
	if (!trigger) {
		return automaticCompressionResult({
			outcome: "not_needed",
			reason: "prompt_and_history_within_budget",
			attempted: false,
			...measurement,
		});
	}
	// Compression can only shrink the history. When the prompt is over budget
	// but the native history is already small (typically the raw tail right
	// after a compression, with a large document keeping the packet over
	// budget), summarizing it would save next to nothing and put a control
	// call in front of every turn. Without native history (legacy flattened
	// session context) the history size is not measurable here, so the
	// trigger stands.
	if (
		trigger === "prompt_over_budget" &&
		(params.historyMessages?.length ?? 0) > 0 &&
		fit.historyTokens <
			automaticCompressionMinHistoryTokens(params.contextLimits)
	) {
		return automaticCompressionResult({
			outcome: "not_needed",
			reason: "history_too_small_to_relieve_budget",
			attempted: false,
			...measurement,
		});
	}

	const {
		getLatestValidContextCompressionSnapshot,
		listContextCompressionSnapshots,
		listContextCompressionSourceMessages,
		runContextCompression,
	} = await import("./context-compression");
	// A resume of a reply that stopped to ask sends the person's message and the
	// segments saved so far again, as the run's continuation, and the history ends
	// before that message (`historyBeforeMessageId`). The source ends there too: those
	// rows are not history, and compressing them would summarize what the run is about
	// to send a second time, and draw a compression marker between two segments of one
	// reply. Every other turn names no such message, and the source is the whole chat.
	const sourceMessages = rowsBefore(
		await listContextCompressionSourceMessages(params.sessionId),
		params.constructedContextParams.historyBeforeMessageId,
	);
	const priorSnapshot = await getLatestValidContextCompressionSnapshot({
		userId: params.user.id,
		conversationId: params.sessionId,
	}).catch(() => null);
	const pendingSourceMessages = priorSnapshot
		? sourceMessages.filter(
				(message) =>
					message.messageSequence > priorSnapshot.sourceEndMessageSequence,
			)
		: sourceMessages;
	if (pendingSourceMessages.length === 0) {
		return automaticCompressionResult({
			outcome: "not_possible",
			reason: "no_pending_source_messages",
			attempted: false,
			trigger,
			...measurement,
			sourceMessageCount: 0,
		});
	}
	const { compress, rawTail } = splitAutomaticCompressionSource(
		pendingSourceMessages,
		params.contextLimits,
	);
	const compressibleSourceMessages = boundAutomaticCompressionChunk(
		compress,
		params.contextLimits,
	);
	if (compressibleSourceMessages.length === 0) {
		return automaticCompressionResult({
			outcome: "not_possible",
			reason: "only_recent_turns_pending",
			attempted: false,
			trigger,
			...measurement,
			sourceMessageCount: 0,
		});
	}
	const backoffReason = automaticCompressionBackoffReason({
		attempts: (await listContextCompressionSnapshots(params.sessionId)).filter(
			(attempt) => attempt.userId === params.user?.id,
		),
		priorSnapshotEndSequence: priorSnapshot?.sourceEndMessageSequence ?? 0,
		compressEndSequence:
			compressibleSourceMessages[compressibleSourceMessages.length - 1]
				?.messageSequence ?? 0,
		now: Date.now(),
	});
	if (backoffReason) {
		return automaticCompressionResult({
			outcome: "not_possible",
			reason: backoffReason,
			attempted: false,
			trigger,
			...measurement,
			sourceMessageCount: compressibleSourceMessages.length,
		});
	}

	console.info(
		`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Running automatic context compression before model call`,
		{
			sessionId: params.sessionId,
			modelId: params.modelId,
			trigger,
			...measurement,
			inputTokenBudget: fit.inputTokenBudget,
			sourceMessageCount: compressibleSourceMessages.length,
			rawTailMessageCount: rawTail.length,
			priorSnapshotId: priorSnapshot?.id ?? null,
		},
	);

	const snapshot = await runContextCompression({
		conversationId: params.sessionId,
		userId: params.user.id,
		trigger: "automatic",
		selectedModelId: params.modelId,
		controlMessageSender: withAutomaticCompressionDeadline(
			params.controlMessageSender,
			params.signal
				? AbortSignal.any([
						params.signal,
						AbortSignal.timeout(AUTOMATIC_COMPRESSION_DEADLINE_MS),
					])
				: AbortSignal.timeout(AUTOMATIC_COMPRESSION_DEADLINE_MS),
		),
		sourceMessages: compressibleSourceMessages,
		priorSnapshot,
		targetTokenEstimate: params.contextLimits.targetConstructedContext,
		budget: {
			maxModelContext: params.contextLimits.maxModelContext,
			targetConstructedContext: params.contextLimits.targetConstructedContext,
		},
	});
	if (snapshot.status !== "valid") {
		console.warn(
			`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Automatic context compression failed validation`,
			{
				sessionId: params.sessionId,
				modelId: params.modelId,
				snapshotId: snapshot.id,
				failureReason: snapshot.failureReason,
			},
		);
		return automaticCompressionResult({
			outcome: "failed",
			reason: snapshot.failureReason ?? "snapshot_validation_failed",
			attempted: true,
			trigger,
			...measurement,
			sourceMessageCount: compressibleSourceMessages.length,
			snapshotId: snapshot.id,
		});
	}

	const context = await buildConstructedContext({
		...params.constructedContextParams,
		reuseFrom: params.reuseFromContext,
	});
	return automaticCompressionResult({
		context,
		outcome: "succeeded",
		reason: "snapshot_valid",
		attempted: true,
		trigger,
		...measurement,
		sourceMessageCount: compressibleSourceMessages.length,
		snapshotId: snapshot.id,
	});
}

function inferContextTraceSource(sectionName: string): ContextTraceSource {
	const normalized = sectionName.toLowerCase();
	if (normalized.includes("attachment")) return "attachment";
	if (normalized.includes("generated")) return "generated_output";
	if (normalized.includes("user memory")) return "memory";
	if (normalized.includes("session")) return "session";
	if (normalized.includes("task")) return "task_state";
	if (normalized.includes("current user message")) return "user";
	if (normalized.includes("evidence") || normalized.includes("working")) {
		return "working_set";
	}
	if (normalized.includes("document")) return "document";
	return "session";
}

function parseLegacyContextSections(inputValue: string) {
	const matches = Array.from(inputValue.matchAll(/^## (.+)$/gm));
	if (matches.length === 0) {
		return [
			{
				name: "Current User Message",
				source: "user" as const,
				body: inputValue,
				signalReasons: ["current_user_message"],
			},
		];
	}

	return matches.map((match, index) => {
		const name = match[1]?.trim() || "Context Section";
		const bodyStart = (match.index ?? 0) + match[0].length;
		const nextMatch = matches[index + 1];
		const bodyEnd = nextMatch?.index ?? inputValue.length;
		return {
			name,
			source: inferContextTraceSource(name),
			body: inputValue.slice(bodyStart, bodyEnd).trim(),
			signalReasons: [],
			protected:
				name === "Current Attachments" ||
				name === "Session Context" ||
				name === "Task State",
		};
	});
}

function normalizeContextTraceSource(
	source: unknown,
	hasUserContext: boolean,
): ContextTraceContextSource {
	if (
		source === "live" ||
		source === "snapshot" ||
		source === "persisted_fallback" ||
		source === "disabled"
	) {
		return source;
	}
	return hasUserContext ? "mixed" : "disabled";
}

export function emitOutboundContextTrace(params: {
	inputValue: string;
	systemPrompt: string;
	message: string;
	contextLimits: PromptContextLimits;
	outputReserve: number;
	sessionId: string;
	userId?: string | null;
	modelId: ModelId | string | undefined;
	providerId?: string | null;
	modelName: string;
	contextTraceSections?: LegacyContextTraceSectionInput[];
}): void {
	try {
		emitContextTrace(
			buildLegacyContextTrace({
				conversationId: params.sessionId,
				streamId: null,
				userId: params.userId ?? "anonymous",
				modelId: params.modelId ?? "model1",
				providerId: params.providerId ?? null,
				modelName: params.modelName,
				attempt: 1,
				phase: "context_selection",
				contextSource: normalizeContextTraceSource(
					undefined,
					Boolean(params.userId),
				),
				budget: {
					maxModelContext: params.contextLimits.maxModelContext,
					targetConstructedContext:
						params.contextLimits.targetConstructedContext,
					reservedEstimate:
						estimateTokenCount(params.systemPrompt) +
						estimateTokenCount(params.message),
					promptEstimate: estimateTokenCount(params.inputValue),
					outputReserve: params.outputReserve,
					wasBudgetEnforced:
						estimateTokenCount(params.inputValue) >=
						params.contextLimits.targetConstructedContext,
				},
				sections:
					params.contextTraceSections ??
					parseLegacyContextSections(params.inputValue),
				limitations: [],
				warnings: [],
				fallbacks: [],
			}),
		);
	} catch (error) {
		console.warn("[CONTEXT_TRACE] Failed to emit context trace", {
			conversationId: params.sessionId,
			modelId: params.modelId ?? "model1",
			error,
		});
	}
}

type PrepareOutboundChatContextParams = {
	message: string;
	sessionId: string;
	modelConfig: NormalChatContextModelConfig;
	user?: AuthenticatedPromptUser;
	attachmentIds?: string[];
	canvasSelection?: import("$lib/shared/artifacts/canvas").CanvasSelection;
	activeDocumentArtifactId?: string;
	attachmentTraceId?: string;
	systemPromptAppendix?: string;
	personalityPrompt?: string;
	// The turn's standing guidance (personal, and from Slice D on the project
	// scope), resolved by the caller. This boundary does not resolve it: the
	// read belongs to services/instructions.ts, and keeping it out of here
	// keeps prompt assembly free of DB reads.
	instructions?: ResolvedTurnInstructions | null;
	// The person's stored IANA time zone ("Europe/Budapest"), resolved by the
	// caller for the same reason: the read belongs to
	// chat-turn/turn-time-zone.ts. Null (nothing stored yet) or a name this
	// runtime does not know gives the guidance the server's date and the words
	// "time zone is unknown" (buildTimeContextLine).
	timeZone?: string | null;
	// What this turn can do about pictures and videos, resolved by the caller
	// (TurnPictureMaking): the turn guidance follows it, and a person who
	// switched them off is told nothing about make_image.
	pictureMaking?: TurnPictureMaking;
	forceWebSearch?: boolean;
	skipDefaultRuntimeGuidance?: boolean;
	systemPromptOverride?: string;
	modelId?: ModelId | string;
	contextLimits?: PromptContextLimits;
	compressionControlMessageSender?: ContextCompressionControlSender;
	// The turn's abort signal (user stop / request timeout). Today only the
	// automatic compression control calls listen to it.
	signal?: AbortSignal;
	reasoningDepthEffort?: ReasoningDepthEffort;
	onContextPreparationActivity?: NormalChatContextPreparationActivityCallback;
	// Issue 8.1 — the turn's resolved active capability set (calendar/email/
	// etc.), resolved by the caller (resolveActiveCapabilities) BEFORE calling
	// prepareOutboundChatContext rather than after, specifically so the
	// proactive_connector_context stage can gate its fetch on it. Undefined
	// (older/partial call sites) is treated the same as an empty set — the
	// stage simply injects nothing, never fails the turn.
	activeConnectionCapabilities?: ReadonlySet<Capability>;
	allowPersonalData?: boolean;
	// How prior-turn tool activity is replayed in the history (provider
	// capability, resolved by the caller). Defaults to native.
	historyToolMessages?: "native" | "flatten";
	// App-generated URL prefetch may need text evidence even when real model
	// history and native in-flight tool calls remain supported.
	prefetchToolMessages?: "native" | "flatten";
	// On-demand skill loading (replaces the former session-based Skill
	// Control Envelope system-prompt appendix): the compact per-user "##
	// Skills available" catalogue line (resolved by the caller from
	// skills/prompt-context.ts's buildSkillCatalogueBlock, since it needs an
	// async DB read) and, for an explicit `$` composer selection, that
	// skill's full instructions forced into this turn's packet. Both ride
	// buildTurnGuidance (the user packet), never the system prompt, so the
	// system message plus tool catalogue stays a stable, cacheable prefix.
	skillCatalogueBlock?: string | null;
	// The drafting rules for a new skill, beside the catalogue: per-turn
	// guidance like it, and gated on the same registry flag by the caller.
	skillDraftGuidance?: string | null;
	pendingSkillInstructions?: string | null;
	// The "## In this chat" artifact catalogue (see buildTurnGuidance above),
	// resolved by the caller for the same reason skillCatalogueBlock is: it
	// needs a DB read this boundary does not perform.
	artifactCatalogueBlock?: string | null;
	// The model of this turn can see images (vision/model-vision.ts's
	// providerCanSeeImages, resolved by the caller): the pictures among the
	// attachments are prepared and returned as `currentImages`, and the turn
	// guidance names any the limit left out. Without it a message that attaches
	// an image tells the model it cannot see.
	collectImages?: boolean;
	// The card pictures attached to this message and the marks drawn on one
	// picture (chat-turn/request.ts); with the open picture
	// (`activeDocumentArtifactId`) and the uploads they are the message's
	// numbered pictures (images/turn-pictures.ts).
	pictureRefs?: readonly PictureRef[];
	imageMarks?: ImageMarksRequest | null;
	// A resume of a reply that stopped to ask the person ("Ask me first"): the
	// history ends before this message (the person's own, which the resume sends
	// again as the current one), because the reply so far comes back after it as
	// the run's continuation. Carried by `constructedContextParams` so the rebuild
	// after automatic compression ends at the same message.
	historyBeforeMessageId?: string;
	// The page for a pasted address was read when the reply began and the
	// continuation carries it, so this turn reads no page.
	skipWebPrefetch?: boolean;
	// What the engine will charge beside the context this builds: the tool
	// catalogue and its margin (chat-turn/context-budget.ts). Resolved by the
	// caller, which owns the turn's tools. When given, the context is built to a
	// target that leaves that room, and every reader below this point (the history
	// window, the evidence budgets, automatic compression, the status the page
	// shows, the output budget returned) reads the lowered limits. Absent, the
	// limits are used as given.
	requestRoom?: RequestRoom;
	logLabel: string;
};

function applyConstructedContextToPreparationState(
	state: OutboundChatContextPreparationState,
	constructed: ConstructedContextResult,
): OutboundChatContextPreparationState {
	return {
		...state,
		inputValue: constructed.inputValue,
		historyMessages: constructed.historyMessages,
		historyWindow: constructed.historyWindow,
		turnImages: constructed.turnImages,
		turnPictures: constructed.turnPictures,
		contextStatus: constructed.contextStatus,
		taskState: constructed.taskState,
		contextDebug: constructed.contextDebug,
		contextTraceSections: constructed.contextTraceSections,
		reuseData: constructed._reuseData,
	};
}

function requirePreparationValue<T>(value: T | undefined, label: string): T {
	if (value === undefined) {
		throw new Error(`Missing normal chat context preparation value: ${label}`);
	}
	return value;
}

// Builds the outbound system prompt from turn-level params only (base
// prompt, model identity, response language, reasoning depth, active
// connections, personality/appendix). None of these depend on the evolving
// `inputValue` — unlike the deleted guidance-pack selector, tool usage
// guidance no longer varies with message content — so this is safe to call
// once per turn; later pipeline stages that splice text into `inputValue`
// (forced web prefetch, proactive connector context, automatic compression)
// do not need to rebuild the system prompt.
function buildPreparationSystemPrompt(
	params: PrepareOutboundChatContextParams,
	state: OutboundChatContextPreparationState,
): { systemPrompt: string } {
	return {
		systemPrompt: buildOutboundSystemPrompt({
			basePrompt: requirePreparationValue(
				state.baseSystemPrompt,
				"baseSystemPrompt",
			),
			inputValue: state.inputValue,
			modelDisplayName: params.modelConfig.displayName,
			modelName: params.modelConfig.modelName,
			systemPromptAppendix: params.systemPromptAppendix,
			personalityPrompt: params.personalityPrompt,
			instructions: params.instructions,
			forceWebSearch: params.forceWebSearch,
			reasoningDepthEffort: params.reasoningDepthEffort,
			skipDefaultRuntimeGuidance: params.skipDefaultRuntimeGuidance,
			hasActiveConnections: Boolean(
				params.activeConnectionCapabilities &&
					params.activeConnectionCapabilities.size > 0,
			),
		}),
	};
}

function resolveAutomaticCompressionModelId(
	modelId: ModelId | string | undefined,
): ModelId {
	if (modelId && isProviderModelId(modelId)) {
		return modelId;
	}
	return modelId === "model2" ? "model2" : "model1";
}

type AutomaticContextCompressionStageResult = {
	decision: AutomaticContextCompressionResult;
	rebuiltContext: ConstructedContextResult | null;
};

async function runAutomaticContextCompressionStage(input: {
	params: PrepareOutboundChatContextParams;
	inputValue: string;
	historyMessages?: ModelMessage[];
	historyWindow?: ConstructedContextResult["historyWindow"];
	turnGuidance: string;
	imageTokens: number;
	systemPrompt: string;
	contextLimits: PromptContextLimits;
	constructedContextParams: ConstructedContextTurnParams | null;
	reuseData?: ConstructedContextReuseData;
}): Promise<AutomaticContextCompressionStageResult> {
	const decision = await maybeRunAutomaticContextCompression({
		user: input.params.user,
		sessionId: input.params.sessionId,
		message: input.params.message,
		modelId: resolveAutomaticCompressionModelId(input.params.modelId),
		modelConfig: input.params.modelConfig,
		contextLimits: input.contextLimits,
		inputValue: input.inputValue,
		historyMessages: input.historyMessages,
		historyWindow: input.historyWindow,
		turnGuidance: input.turnGuidance,
		imageTokens: input.imageTokens,
		systemPrompt: input.systemPrompt,
		constructedContextParams: input.constructedContextParams,
		controlMessageSender: input.params.compressionControlMessageSender,
		reuseFromContext: input.reuseData,
		signal: input.params.signal,
	}).catch((error) => {
		console.warn(
			`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Automatic context compression skipped`,
			{
				sessionId: input.params.sessionId,
				modelId: input.params.modelId ?? "model1",
				error: error instanceof Error ? error.message : String(error),
			},
		);
		return automaticCompressionResult({
			outcome: "failed",
			reason: error instanceof Error ? error.message : String(error),
			attempted: true,
		});
	});

	if (!decision.context) {
		return {
			decision,
			rebuiltContext: null,
		};
	}

	return {
		decision,
		rebuiltContext: decision.context,
	};
}

async function runForcedWebPrefetchStage(input: {
	params: PrepareOutboundChatContextParams;
	state: OutboundChatContextPreparationState;
}): Promise<
	Pick<
		OutboundChatContextPreparationState,
		"inputValue" | "prefetchedToolCalls" | "prefetchedToolMessages"
	>
> {
	// A resume of a reply that asked reads nothing again: the page for a pasted
	// address was read when the reply began, and the continuation carries it as the
	// finished fetch_url exchange it was. Inlined prefetch evidence instead rides
	// inputValue, which the resume rebuilds without it; this stage does not
	// reconstruct that evidence on a resume.
	if (input.params.skipWebPrefetch) {
		return {
			inputValue: input.state.inputValue,
			prefetchedToolCalls: [],
			prefetchedToolMessages: [],
		};
	}
	const webPrefetch = await maybePrefetchWebSearch({
		inputValue: input.state.inputValue,
		message: input.params.message,
		sessionId: input.params.sessionId,
		modelId: input.params.modelId,
		historyToolMessages: input.params.historyToolMessages,
		prefetchToolMessages: input.params.prefetchToolMessages,
	});
	// Prefetch never passes through the turn's tool set. Note the retrieved
	// result independently of its native or inlined model-facing representation,
	// so the user's source ledger and the turn's address check learn of it here
	// (docs/plans/exfil-channels): its sources are what the tool row shows icons
	// for, and its links are what fetch_url may follow.
	const userId = input.params.user?.id;
	if (userId && webPrefetch.prefetchedToolCalls.length > 0) {
		noteWebPrefetch({
			userId,
			conversationId: input.params.sessionId,
			toolCalls: webPrefetch.prefetchedToolCalls,
			retrievedResult: webPrefetch.retrievedResult,
		});
	}
	return {
		inputValue: webPrefetch.inputValue,
		prefetchedToolCalls: webPrefetch.prefetchedToolCalls,
		prefetchedToolMessages: webPrefetch.prefetchedToolMessages,
	};
}

// Issue 8.1 — proactive_connector_context stage. Mirrors
// runForcedWebPrefetchStage above: build the (locality-gated,
// budget-bounded) block in a separate module and splice it in with the SAME
// insertContextBeforeCurrentMessage helper the web-prefetch stage uses.
// Never throws: buildProactiveConnectorContext already fails safe (silently
// skips a broken connector, withholds on distill-unavailable), and the
// `.catch` below is a second backstop so a bug in that module can never
// abort the chat turn — same posture as maybePrefetchWebSearch's own
// try/catch.
async function runProactiveConnectorContextStage(input: {
	params: PrepareOutboundChatContextParams;
	state: OutboundChatContextPreparationState;
}): Promise<Pick<OutboundChatContextPreparationState, "inputValue">> {
	const { params, state } = input;
	const userId = params.user?.id;
	const activeCapabilities = params.activeConnectionCapabilities;
	if (
		params.allowPersonalData === false ||
		!userId ||
		!activeCapabilities ||
		(!activeCapabilities.has("calendar") && !activeCapabilities.has("email"))
	) {
		return { inputValue: state.inputValue };
	}

	const built = await buildProactiveConnectorContext({
		userId,
		conversationId: params.sessionId,
		modelId: params.modelId ?? "model1",
		message: params.message,
		activeCapabilities,
		targetConstructedContextTokens: requirePreparationValue(
			state.contextLimits,
			"contextLimits",
		).targetConstructedContext,
	}).catch((error) => {
		console.warn(
			`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Proactive connector context skipped`,
			{
				sessionId: params.sessionId,
				modelId: params.modelId ?? "model1",
				error: error instanceof Error ? error.message : String(error),
			},
		);
		return null;
	});

	if (!built) {
		return { inputValue: state.inputValue };
	}

	return {
		inputValue: insertContextBeforeCurrentMessage(
			state.inputValue,
			params.message,
			built.block,
		),
	};
}

function runPromptBudgetStage(input: {
	params: PrepareOutboundChatContextParams;
	state: OutboundChatContextPreparationState;
}): Pick<
	OutboundChatContextPreparationState,
	"inputValue" | "outputTokenBudget"
> {
	const budgetedPrompt = applyOutboundPromptBudget({
		inputValue: input.state.inputValue,
		message: input.params.message,
		systemPrompt: requirePreparationValue(
			input.state.systemPrompt,
			"systemPrompt",
		),
		contextLimits: requirePreparationValue(
			input.state.contextLimits,
			"contextLimits",
		),
		maxTokens: input.params.modelConfig.maxTokens,
		sessionId: input.params.sessionId,
		modelId: input.params.modelId ?? "model1",
		modelName: input.params.modelConfig.modelName,
		providerId: input.params.modelConfig.providerId ?? null,
		automaticCompression: input.state.automaticCompression,
		imageTokens: sumTurnImageTokens(input.state.turnImages?.pictureImages),
	});
	return {
		inputValue: budgetedPrompt.inputValue,
		outputTokenBudget: budgetedPrompt.outputTokenBudget,
	};
}

export async function prepareOutboundChatContext(
	given: PrepareOutboundChatContextParams,
): Promise<PreparedOutboundChatContext> {
	let runtimeConfig: RuntimeConfig | undefined;
	const getPreparationConfig = () => {
		runtimeConfig ??= getConfig();
		return runtimeConfig;
	};
	const configuredLimits =
		given.contextLimits ??
		resolvePromptContextLimits({
			modelId: given.modelId ?? "model1",
			contextLimits: given.modelConfig.contextLimits,
			runtimeConfig: getPreparationConfig(),
		});
	// The request around the context takes its room first: the target the context
	// is built to is lowered once, here, so that no reader below sees the
	// configured one. The output cap preparation works with is the one the request
	// will carry (the configured cap held to what the configured target leaves);
	// the returned budget still says what was configured.
	const configuredMaxTokens = given.modelConfig.maxTokens;
	const fitted =
		given.requestRoom &&
		typeof configuredMaxTokens === "number" &&
		configuredMaxTokens >= 1
			? fitContextLimitsToRequest({
					...given.requestRoom,
					limits: configuredLimits,
					maxTokens: configuredMaxTokens,
				})
			: null;
	const contextLimits = fitted?.limits ?? configuredLimits;
	const params: PrepareOutboundChatContextParams = fitted
		? {
				...given,
				modelConfig: { ...given.modelConfig, maxTokens: fitted.maxTokens },
			}
		: given;
	// The clock is read once for the turn. The guidance and the memory
	// section's ages both read it, so a minute that turns between the first
	// build and a rebuild after automatic compression cannot make them differ.
	const turnNow = new Date();
	const constructedContextParams: ConstructedContextTurnParams | null = params
		.user?.id
		? {
				userId: params.user.id,
				conversationId: params.sessionId,
				message: params.message,
				attachmentIds: params.attachmentIds,
				activeDocumentArtifactId: params.activeDocumentArtifactId,
				attachmentTraceId: params.attachmentTraceId,
				modelId: params.modelId,
				contextLimits,
				historyToolMessages: params.historyToolMessages,
				collectImages: params.collectImages,
				pictureRefs: params.pictureRefs,
				imageMarks: params.imageMarks,
				historyBeforeMessageId: params.historyBeforeMessageId,
				allowPersonalData: params.allowPersonalData,
				now: turnNow,
			}
		: null;
	// The guidance rides the user turn (see appendTurnGuidance): automatic
	// compression measures it and the prepared context returns the same text.
	// Only its image lines depend on the constructed context (which pictures
	// were sent and which the limit left out), and a rebuild after compression
	// keeps those, so both calls build the same text.
	const buildGuidanceFor = (turnImages: TurnImages) =>
		buildTurnGuidance({
			canvasSelection: params.canvasSelection,
			now: turnNow,
			timeZone: params.timeZone,
			reasoningDepthEffort: params.reasoningDepthEffort,
			skipDefaultRuntimeGuidance: params.skipDefaultRuntimeGuidance,
			forceWebSearch: params.forceWebSearch,
			skillCatalogueBlock: params.skillCatalogueBlock,
			skillDraftGuidance: params.skillDraftGuidance,
			pendingSkillInstructions: params.pendingSkillInstructions,
			artifactCatalogueBlock: params.artifactCatalogueBlock,
			pictureMaking: params.pictureMaking,
			imageGuidance: buildTurnImageGuidance({
				canSee: params.collectImages === true,
				turnImages,
				// With no picture server, or the person's Pictures and videos switched
				// off, there is no make_image to limit; the config is only read for a
				// message that has pictures.
				referenceCap:
					turnImages.pictures.length > 0 &&
					params.pictureMaking !== "switched_off" &&
					isImageMakingConfigured(getConfig())
						? getImageReferenceCap()
						: null,
			}),
		});
	const { state, timings } =
		await runNormalChatContextPreparationStages<OutboundChatContextPreparationState>(
			{
				plan: getDefaultNormalChatContextPreparationPlan(),
				initialState: {
					inputValue: params.message,
					prefetchedToolCalls: [],
					prefetchedToolMessages: [],
					contextLimits,
				} satisfies OutboundChatContextPreparationState,
				handlers: {
					plan: (currentState) => currentState,
					constructed_context: async (currentState) => {
						if (!constructedContextParams) {
							return currentState;
						}

						const constructed = await buildConstructedContext(
							constructedContextParams,
						);
						return applyConstructedContextToPreparationState(
							currentState,
							constructed,
						);
					},
					attachment_trace: (currentState) => {
						const attachmentSection = summarizeAttachmentSectionInInput(
							currentState.inputValue,
						);
						if ((params.attachmentIds?.length ?? 0) > 0) {
							logAttachmentTrace("normal_chat_context", {
								traceId: params.attachmentTraceId ?? null,
								sessionId: params.sessionId,
								inputValueLength: currentState.inputValue.length,
								hasCurrentAttachmentsMarker: attachmentSection.hasMarker,
								attachmentSectionPreview: attachmentSection.preview,
								attachmentSectionPreviewHash: attachmentSection.previewHash,
							});
							if (!attachmentSection.hasMarker) {
								console.warn(
									`${NORMAL_CHAT_CONTEXT_LOG_PREFIX} Attachment marker missing from outgoing ${params.logLabel}`,
									{
										sessionId: params.sessionId,
										attachmentIds: params.attachmentIds ?? [],
										traceId: params.attachmentTraceId ?? null,
										inputValueLength: currentState.inputValue.length,
									},
								);
							}
						}
						return currentState;
					},
					base_prompt: async () => {
						const configuredBasePrompt =
							params.systemPromptOverride ??
							(getPreparationConfig().systemPrompt ||
								params.modelConfig.systemPrompt);
						const baseSystemPrompt =
							params.user?.id && !params.systemPromptOverride
								? await buildEnhancedSystemPrompt(configuredBasePrompt, {
										userId: params.user.id,
										displayName: params.user.displayName,
										email: params.user.email,
									})
								: getSystemPrompt(configuredBasePrompt);
						return { baseSystemPrompt };
					},
					system_prompt: (currentState) => ({
						...buildPreparationSystemPrompt(params, currentState),
					}),
					automatic_compression: async (currentState) => {
						const contextLimits = requirePreparationValue(
							currentState.contextLimits,
							"contextLimits",
						);
						const systemPrompt = requirePreparationValue(
							currentState.systemPrompt,
							"systemPrompt",
						);
						const turnImages = currentState.turnImages ?? noTurnImages();
						const compressionStage = await runAutomaticContextCompressionStage({
							params,
							inputValue: currentState.inputValue,
							historyMessages: currentState.historyMessages,
							historyWindow: currentState.historyWindow,
							turnGuidance: buildGuidanceFor(turnImages),
							imageTokens: sumTurnImageTokens(turnImages.pictureImages),
							systemPrompt,
							contextLimits,
							constructedContextParams,
							reuseData: currentState.reuseData,
						});
						let nextState: OutboundChatContextPreparationState = {
							...currentState,
							contextLimits,
							automaticCompression: compressionStage.decision,
						};
						if (compressionStage.rebuiltContext) {
							// The system prompt does not depend on `inputValue` any more
							// (see buildPreparationSystemPrompt), so a rebuilt constructed
							// context does NOT require rebuilding `systemPrompt` here —
							// only the context-derived fields (inputValue, contextStatus,
							// etc.) need to move onto the compressed context.
							nextState = applyConstructedContextToPreparationState(
								nextState,
								compressionStage.rebuiltContext,
							);
						}
						return nextState;
					},
					forced_web_prefetch: async (currentState) => {
						return runForcedWebPrefetchStage({
							params,
							state: currentState,
						});
					},
					proactive_connector_context: async (currentState) => {
						return runProactiveConnectorContextStage({
							params,
							state: currentState,
						});
					},
					prompt_budget: (currentState) => {
						return runPromptBudgetStage({
							params,
							state: currentState,
						});
					},
				},
				onActivity: params.onContextPreparationActivity,
			},
		);

	const turnImages = state.turnImages ?? noTurnImages();
	const outputTokenBudget = requirePreparationValue(
		state.outputTokenBudget,
		"outputTokenBudget",
	);
	return {
		inputValue: state.inputValue,
		turnGuidance: buildGuidanceFor(turnImages),
		historyMessages: state.historyMessages ?? [],
		currentImages: turnImages.images,
		turnPictureImages: turnImages.pictureImages,
		turnPictures: state.turnPictures ?? emptyTurnPictureIndex(),
		systemPrompt: requirePreparationValue(state.systemPrompt, "systemPrompt"),
		contextStatus: state.contextStatus
			? {
					...state.contextStatus,
					parts: measureContextRoomParts({
						message: params.message,
						packet: state.inputValue,
						history: state.historyMessages ?? [],
						sections: state.contextTraceSections,
						imageTokens: sumTurnImageTokens(turnImages.pictureImages),
					}),
				}
			: undefined,
		taskState: state.taskState,
		contextDebug: state.contextDebug,
		contextTraceSections: state.contextTraceSections,
		prefetchedToolCalls: state.prefetchedToolCalls,
		prefetchedToolMessages: state.prefetchedToolMessages,
		// Built with the cap the request carries; the budget says what was
		// configured and whether it was cut, as it did before the fit existed.
		outputTokenBudget:
			fitted && fitted.maxTokens !== configuredMaxTokens
				? {
						...outputTokenBudget,
						configuredMaxTokens: configuredMaxTokens ?? null,
						outputReserveClamped:
							configuredMaxTokens !== outputTokenBudget.effectiveMaxTokens,
					}
				: outputTokenBudget,
		contextLimits: requirePreparationValue(
			state.contextLimits,
			"contextLimits",
		),
		contextPreparationTimings: timings.map((timing) => ({ ...timing })),
		// Read off the same resolved value buildOutboundSystemPrompt just
		// rendered sections from, so the record and the prompt agree by
		// construction. No storage access happens here.
		instructionsApplied: resolveInstructionScopeApplication(
			params.instructions,
		),
	};
}
