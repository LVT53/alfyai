import {
	type GenerateTextStepEndEvent,
	generateText,
	type JSONValue,
	type LanguageModel,
	type ModelMessage,
	type PrepareStepFunction,
	streamText,
	type TextStreamPart,
	type ToolResultPart,
	type ToolSet,
} from "ai";
import { TurnDeadlineReason } from "$lib/server/utils/turn-deadline-reason";
import { hasVisibleCharacter } from "$lib/services/stream-protocol";
import { ASK_USER_TOOL_NAME, isAskPauseOutput } from "$lib/shared/ask-user";
import type {
	NormalChatAttemptUsage,
	NormalChatCompletion,
	NormalChatExecutionState,
	NormalChatStopCause,
} from "$lib/shared/normal-chat-completion";
import {
	createNormalChatOutputJournal,
	joinAnswerSteps,
	type NormalChatOutputEvent,
	type NormalChatOutputPhase,
	type NormalChatOutputScope,
	projectNormalChatOutput,
	sanitizeNormalChatAnswer,
} from "$lib/shared/normal-chat-output";
import { estimateTokenCount } from "$lib/utils/tokens";
import { estimateHistoryMessagesTokens } from "../chat-turn/conversation-history";
import { providerAllowsPersonalData } from "../connections/host-locality";
import { CALL_NOT_STARTED_ERROR } from "../normal-chat-tools/call-not-started";
import { boundedWebReadFailure } from "../normal-chat-tools/model-payload-budget";
import { stableStringify } from "../normal-chat-tools/stable-stringify";
import {
	providerCanSeeImages,
	providerRunsLocally,
} from "../vision/provider-vision";
import {
	projectStepImageEntries,
	type StepImageEntry,
} from "../vision/step-images";
import { buildStepImagesMessage, stripImageParts } from "../vision/turn-images";
import {
	buildCompletionTools,
	createCompletionReadBudget,
	measureReadResultFraming,
	type NormalChatCallOutcome,
	toolCallRepairFunction,
} from "./completion-tools";
import {
	CONTEXT_GUARD_MARGIN_TOKENS,
	countToolCatalogueTokens,
} from "./context-guard";
import { cloneNormalChatContextValue } from "./continuation-codec";
import type {
	NormalChatModelRunModelMetadata,
	NormalChatModelRunUsage,
	PlainNormalChatModelRunParams,
	PlainNormalChatModelRunResult,
	StreamingNormalChatModelRunEvent,
	StreamingNormalChatModelRunParams,
} from "./index";
import { resolveModelCallSampling } from "./sampling";

export type NormalChatExecution = {
	executionId: string;
	turnId: string;
	segmentId: string;
	attemptId: string;
	stepId: string;
	callId: string;
	toolName: string;
	input: unknown;
	state: NormalChatExecutionState;
	providerExecuted: boolean;
	preliminary: boolean;
	output?: unknown;
	modelOutput?: ToolResultPart["output"];
	providerOptions?: ToolResultPart["providerOptions"];
	delivered?: boolean;
};
export type NormalChatContinuationStep = {
	segmentId: string;
	attemptId: string;
	stepId: string;
	phase: NormalChatOutputPhase;
	response: ModelMessage[];
	/** Failed pre-work output is retained for audit, never supplied to a fallback. */
	responseExcludedFromContext?: boolean;
	/**
	 * Written by a provider that failed after tools ran, whose closing moved to
	 * another provider. The response stays whole for audit; what the destination
	 * is sent of it is `forAnotherProvider`'s.
	 */
	fromFailedProvider?: boolean;
	finished: boolean;
	toolAttempted: boolean;
	finishReason: string | null;
	/** Canonical insert boundary, BEFORE destination projection; never fetch these again. */
	inserts: ModelMessage[];
	imageEntries: StepImageEntry[];
	/** Actual outbound observations are evidence, never a replacement for canonical inputs. */
	observedInput?: {
		providerId: string;
		system?: string;
		messages: ModelMessage[];
	};
};
export type NormalChatContinuationSnapshot = {
	version: 1;
	fidelity: "exact";
	turnId: string;
	segmentId: string;
	original: {
		providerId: string;
		providerBaseUrl: string;
		modelName: string;
		provenance?: unknown;
		system?: string;
		messages: ModelMessage[];
	};
	steps: NormalChatContinuationStep[];
	prepared: {
		maxOutputTokens: number | null;
		providerOptions?: Parameters<typeof generateText>[0]["providerOptions"];
	};
	pendingImageEntries: StepImageEntry[];
	executions: NormalChatExecution[];
	events: NormalChatOutputEvent[];
	usage: NormalChatAttemptUsage[];
	sequence: number;
	nextAttempt: number;
	workingSteps: number;
	closingSegments: string[];
	deadlineAt: number;
	totalTimeoutMs: number;
	completion?: NormalChatCompletion;
};
export type NormalChatCompletionPolicy = {
	turnId: string;
	segmentId: string;
	deadlineAt: number;
	totalTimeoutMs: number;
	/** Canonical source/privacy boundaries owned by chat-turn, before any flattening. */
	contextProvenance?: unknown;
	continuation?: NormalChatContinuationSnapshot;
	continuationKind?: "automatic" | "user_resume";
	onOutputEvent?: (event: NormalChatOutputEvent) => void;
	onSnapshot?: (snapshot: NormalChatContinuationSnapshot) => void;
	/** One adapter bound to the effective provider/model; called by Model Run, never by recovery callers. */
	forAttempt?: (context: {
		provider: PlainNormalChatModelRunParams["provider"];
		modelId: string;
		phase: NormalChatOutputPhase;
		attemptId: string;
		toolsAllowed: boolean;
		snapshot: Readonly<NormalChatContinuationSnapshot>;
	}) =>
		| NormalChatAttemptPolicy
		| null
		| Promise<NormalChatAttemptPolicy | null>;
	/** Only an explicitly owned abort cause distinguishes request deadline from a person stopping. */
	abortCause?: () => "user_stop" | "deadline" | "transport_error";
};
export type NormalChatAttemptPolicy = {
	/** Retain the audit journal but start outbound history at this attempt. */
	omitPriorAttemptContext?: boolean;
	/** Omit only when retaining initial tools on the SAME effective model. Explicitly undefined disables tools. */
	tools?: ToolSet;
	/** Existing recorder/envelope facts, not prose or tool-name guesses. Unknown defaults uncertain. */
	classifyExecution?: (
		execution: Readonly<NormalChatExecution>,
		result: { success: boolean; output?: unknown; error?: unknown },
	) => "succeeded" | "failed" | "definitely_not_executed" | "uncertain";
	/** Real delivering operation ownership; later calls invalidate a previous delivery. */
	isDelivery?: (execution: Readonly<NormalChatExecution>) => boolean;
	/** Required for a resumed segment with prior operations; new call IDs prove nothing. */
	authorizeExecution?: (
		proposal: Readonly<NormalChatExecution>,
		prior: readonly NormalChatExecution[],
	) =>
		| { kind: "new" }
		| { kind: "reuse"; executionId: string }
		| { kind: "refuse" };
	/** Whole-context policy after step-local vision projection; lossless canonical inputs remain in snapshot. Null fails closed. */
	projectContext?: (input: {
		snapshot: Readonly<NormalChatContinuationSnapshot>;
		system?: string;
		messages: ModelMessage[];
		provider: PlainNormalChatModelRunParams["provider"];
	}) => { system?: string; messages: ModelMessage[] } | null;
};
type Params = (
	| PlainNormalChatModelRunParams
	| StreamingNormalChatModelRunParams
) & { completionPolicy: NormalChatCompletionPolicy };
export type NormalChatCompletionDependencies = {
	model: LanguageModel;
	maxModelContext?: number;
	providerOptions: Parameters<typeof generateText>[0]["providerOptions"];
	stopWhen: Parameters<typeof generateText>[0]["stopWhen"];
	validateTools?: (tools: ToolSet | undefined) => void;
	firstOutputTimeoutMs?: () => Promise<number | null>;
	metadata: (responseModel: string) => NormalChatModelRunModelMetadata;
	mapUsage: (
		usage: GenerateTextStepEndEvent<ToolSet>["usage"],
		metadata?: unknown,
	) => NormalChatModelRunUsage;
	fallback?: (error: unknown) => Promise<{
		provider: Params["provider"];
		modelId: Params["modelId"];
		dependencies: NormalChatCompletionDependencies;
	} | null>;
};
const closingInstruction =
	"Complete the original request using the evidence and working text already present. Preserve useful completed subanswers. Do not repeat already committed answer parts. Tools are unavailable. State unresolved limitations honestly.";
class CompletionExit extends Error {
	constructor(readonly causeCode: NormalChatStopCause) {
		super(causeCode);
	}
}
function cause(reason: string | null): NormalChatStopCause {
	if (reason === "stop") return "natural_stop";
	if (reason === "length") return "length";
	if (reason === "content-filter") return "content_filter";
	return "stream_end";
}
function clone<T>(value: T): T {
	return cloneNormalChatContextValue(value);
}

/**
 * A step written by a provider that failed, as the provider the closing moved to
 * is sent it. Reasoning belongs to the model that wrote it, so none of it goes to
 * another provider here (a stored reply's history never replays any, and the
 * flatten and local-to-cloud gates drop it). A step that finished keeps its words
 * and its calls. A step that never finished is a turn cut off in the middle of a
 * word: its words go too, and only what settled in it stays, a tool call that has
 * its result, with that result.
 */
function forAnotherProvider(step: NormalChatContinuationStep): ModelMessage[] {
	const settled = new Set<string>();
	for (const message of step.response)
		if (Array.isArray(message.content))
			for (const part of message.content)
				if (part.type === "tool-result") settled.add(part.toolCallId);
	const sent: ModelMessage[] = [];
	for (const message of step.response) {
		if (message.role !== "assistant") {
			// A tool message is results, which are settled by being there.
			sent.push(message);
			continue;
		}
		if (!Array.isArray(message.content)) {
			if (step.finished) sent.push(message);
			continue;
		}
		const content = message.content.filter(
			(part) =>
				part.type !== "reasoning" &&
				(step.finished ||
					((part.type === "tool-call" || part.type === "tool-result") &&
						settled.has(part.toolCallId))),
		);
		if (content.length) sent.push({ ...message, content });
	}
	return sent;
}

/** One engine for plain and streaming. The legacy API enters this ONLY with completionPolicy. */
export async function* runNormalChatCompletion(
	params: Params,
	deps: NormalChatCompletionDependencies,
	streaming: boolean,
): AsyncGenerator<
	StreamingNormalChatModelRunEvent,
	PlainNormalChatModelRunResult
> {
	params = {
		...params,
		maxOutputTokens: params.maxOutputTokens ?? params.provider.maxOutputTokens,
	};
	const policy = params.completionPolicy;
	const selectedProvider = params.provider;
	let attemptPolicy: NormalChatAttemptPolicy = {};
	const snapshot: NormalChatContinuationSnapshot = policy.continuation
		? clone(policy.continuation)
		: {
				version: 1,
				fidelity: "exact",
				turnId: policy.turnId,
				segmentId: policy.segmentId,
				original: {
					providerId: params.provider.id,
					providerBaseUrl: params.provider.baseUrl,
					modelName: params.provider.modelName,
					provenance: clone(policy.contextProvenance),
					system: params.system,
					messages: clone(params.messages),
				},
				steps: [],
				prepared: {
					maxOutputTokens: params.maxOutputTokens ?? null,
					providerOptions: clone(deps.providerOptions),
				},
				pendingImageEntries: [],
				executions: [],
				events: [],
				usage: [],
				sequence: 0,
				nextAttempt: 0,
				workingSteps: 0,
				closingSegments: [],
				deadlineAt: policy.deadlineAt,
				totalTimeoutMs: policy.totalTimeoutMs,
			};
	if (snapshot.turnId !== policy.turnId)
		throw new Error("Continuation belongs to a different requested turn");
	const resumed =
		policy.continuationKind === "user_resume" &&
		snapshot.segmentId !== policy.segmentId;
	if (snapshot.segmentId !== policy.segmentId && !resumed)
		throw new Error(
			"A new segment requires explicit user resume authorization",
		);
	if (resumed) {
		snapshot.segmentId = policy.segmentId;
		snapshot.deadlineAt = policy.deadlineAt;
		snapshot.totalTimeoutMs = policy.totalTimeoutMs;
		delete snapshot.completion;
		snapshot.prepared = {
			maxOutputTokens: params.maxOutputTokens ?? null,
			providerOptions: clone(deps.providerOptions),
		};
	}
	if (policy.continuation && !resumed) {
		params = { ...params, maxOutputTokens: snapshot.prepared.maxOutputTokens };
		if (
			!params.resolveProviderOptions &&
			snapshot.original.providerId === params.provider.id &&
			snapshot.original.modelName === params.provider.modelName
		)
			deps.providerOptions = clone(snapshot.prepared.providerOptions);
	}
	// Automatic continuation cannot extend a deadline or obtain another closing allowance.
	const reserve = Math.min(60000, Math.floor(snapshot.totalTimeoutMs / 4));
	const notify = () => {
		snapshot.pendingImageEntries.push(
			...clone(params.stepImages?.drain() ?? []),
		);
		policy.onSnapshot?.(clone(snapshot));
	};
	const outputJournal = createNormalChatOutputJournal(snapshot.events);
	snapshot.events = outputJournal.events;
	const emit = (scope: NormalChatOutputScope, event: EventBody) => {
		const full = {
			...scope,
			...event,
			sequence: ++snapshot.sequence,
		} as NormalChatOutputEvent;
		outputJournal.append(full);
		policy.onOutputEvent?.(full);
	};
	type EventBody = NormalChatOutputEvent extends infer E
		? E extends NormalChatOutputEvent
			? Omit<E, keyof NormalChatOutputScope | "sequence">
			: never
		: never;
	let workingCause: NormalChatStopCause = "stream_end";
	let stopCause: NormalChatStopCause = "stream_end";
	let outcome: NormalChatCompletion["outcome"] = "incomplete";
	let phase: NormalChatOutputPhase =
		policy.continuation && !resumed ? "closing" : "working";
	let lastScope: NormalChatOutputScope = {
		version: 1,
		turnId: policy.turnId,
		segmentId: policy.segmentId,
		attemptId: `${policy.segmentId}:terminal`,
		stepId: `${policy.segmentId}:terminal:0`,
		phase,
	};
	let finalFinish: PlainNormalChatModelRunResult["finishReason"] = "other";
	let responseModel = params.provider.modelName;
	let closingAttempted = snapshot.closingSegments.includes(policy.segmentId);
	let droppedToolCalls = 0;
	let workingRetryAttempted = false;
	let receivedUpstreamOutput = false;
	let segmentWorkingSteps = snapshot.steps.filter(
		(s) =>
			s.segmentId === policy.segmentId && s.phase === "working" && s.finished,
	).length;
	const priorExecutions = clone(snapshot.executions);
	const uncertain = () =>
		snapshot.executions.some(
			(e) =>
				e.state === "dispatched" ||
				e.state === "uncertain" ||
				(e.providerExecuted && e.state === "proposed"),
		);
	// A proven refusal is not a submitted effect, but is still a tool occurrence.
	// Automatic recovery after it must not regain pre-work executable tools.
	const hasToolOccurrence = () =>
		snapshot.executions.some(
			(e) => e.segmentId === policy.segmentId && e.state !== "proposed",
		);
	// The recovery path must not fail the turn it is recovering: a fallback that
	// cannot be bound (a provider gone, a key that cannot be read) is no fallback.
	const resolveFallback = async (error: unknown) => {
		try {
			return (await deps.fallback?.(error)) ?? null;
		} catch (failure) {
			console.warn(
				"[NORMAL_CHAT_MODEL] fallback could not be resolved; continuing without it",
				{ error: failure instanceof Error ? failure.message : "unknown" },
			);
			return null;
		}
	};
	const externalAbort = () =>
		params.abortSignal?.aborted
			? (policy.abortCause?.() ?? "user_stop")
			: undefined;
	const stopped = () => externalAbort() === "user_stop";
	// The run's text is its own segment's answer: a resume carries the segment that
	// asked, whose words are that segment's answer, not this one's.
	const segmentAnswer = () =>
		projectNormalChatOutput(
			snapshot.events.filter((e) => e.segmentId === policy.segmentId),
		).answer;
	// Complete terminal observations are read-only. A resume is a distinct authorized segment.
	if (snapshot.completion && !resumed) {
		const saved = snapshot.completion;
		return {
			text: segmentAnswer(),
			finishReason: saved.outcome === "answered" ? "stop" : "other",
			usage: aggregateUsage(
				snapshot.usage.filter((entry) => entry.segmentId === policy.segmentId),
			),
			model: deps.metadata(responseModel),
			completion: saved,
			continuation: snapshot,
		};
	}
	const contextResponse = (
		step: NormalChatContinuationStep,
	): ModelMessage[] => {
		if (step.responseExcludedFromContext) return [];
		const response = step.fromFailedProvider
			? forAnotherProvider(step)
			: step.response;
		if (phase !== "closing") return response;
		const results = new Set(
			response.flatMap((message) =>
				message.role === "tool"
					? message.content
							.filter((part) => part.type === "tool-result")
							.map((part) => part.toolCallId)
					: [],
			),
		);
		const unexecuted = new Set(
			snapshot.executions
				.filter(
					(entry) =>
						entry.attemptId === step.attemptId &&
						entry.stepId === step.stepId &&
						// A call the SDK never started (the reply was cut off, or the
						// connection was lost before it ended) stays "proposed".
						(entry.state === "definitely_not_executed" ||
							entry.state === "proposed") &&
						!results.has(entry.callId),
				)
				.map((entry) => entry.callId),
		);
		// A rejected call is not execution evidence. Remove only its unmatched
		// request from the outbound projection; retain the lossless audit journal.
		return response.flatMap((message): ModelMessage[] => {
			if (message.role !== "assistant" || !Array.isArray(message.content))
				return [message];
			const content = message.content.filter(
				(part) => part.type !== "tool-call" || !unexecuted.has(part.toolCallId),
			);
			return content.length ? [{ ...message, content }] : [];
		});
	};
	let outboundAttemptId: string | undefined;
	const contextSteps = () =>
		attemptPolicy.omitPriorAttemptContext
			? snapshot.steps.filter((step) => step.attemptId === outboundAttemptId)
			: snapshot.steps;
	const canonical = (steps = snapshot.steps): ModelMessage[] => {
		const messages = clone(snapshot.original.messages);
		for (const step of steps) {
			messages.push(...clone(step.inserts), ...clone(contextResponse(step)));
		}
		return messages;
	};
	const project = async (messages: ModelMessage[]) => {
		// The journal is lossless; queued pictures are outbound step-local inputs.
		// A truncated/failed step has not consumed its look. Keep it eligible until
		// a clean step completes, including a tools-disabled closing attempt.
		let offset = snapshot.original.messages.length;
		const boundaries = contextSteps().map((saved) => {
			const start = offset;
			offset += saved.inserts.length + contextResponse(saved).length;
			return { saved, start };
		});
		messages = clone(messages);
		let consumed = false;
		for (const { saved, start } of boundaries.reverse()) {
			consumed ||=
				saved.finished &&
				(saved.finishReason === "stop" || saved.finishReason === "tool-calls");
			if (!saved.imageEntries.length) continue;
			const entries = consumed
				? []
				: clone(
						saved.imageEntries.filter(
							(entry) =>
								!entry.connectedAccount ||
								providerAllowsPersonalData(params.provider),
						),
					);
			messages.splice(
				start,
				saved.inserts.length,
				...projectStepImageEntries({
					entries,
					providerCanSee: providerCanSeeImages(params.provider),
					providerIsLocal: providerRunsLocally(params.provider),
				}),
			);
		}
		// Apply whole-context policy AFTER the typed entries have been projected.
		// It may still refuse original context that has no safe destination form.
		const projected = attemptPolicy.projectContext?.({
			snapshot: clone(snapshot),
			system: snapshot.original.system,
			messages: clone(messages),
			provider: params.provider,
		});
		if (
			projected === null ||
			(!attemptPolicy.projectContext &&
				(snapshot.original.providerId !== params.provider.id ||
					snapshot.original.providerBaseUrl !== params.provider.baseUrl ||
					snapshot.original.modelName !== params.provider.modelName))
		)
			throw new CompletionExit("incompatible_continuation");
		const input = projected ?? { system: snapshot.original.system, messages };
		if (!providerCanSeeImages(params.provider))
			input.messages = stripImageParts(input.messages);
		return {
			...input,
			messages: params.gateMessagesForAttempt
				? params.gateMessagesForAttempt(clone(input.messages), params.provider)
				: input.messages,
		};
	};
	// The count is the one the prepared turn charges before it builds the context
	// (context-guard.ts); the engine counts a tool set once a run.
	const catalogueTokens = new WeakMap<ToolSet, Promise<number>>();
	const countCatalogue = (tools: ToolSet | undefined): Promise<number> => {
		if (!tools) return Promise.resolve(0);
		let counted = catalogueTokens.get(tools);
		if (!counted) {
			counted = countToolCatalogueTokens(tools);
			catalogueTokens.set(tools, counted);
		}
		return counted;
	};
	const assertActive = () => {
		const aborted = externalAbort();
		if (aborted) throw new CompletionExit(aborted);
		if (uncertain()) throw new CompletionExit("uncertain_execution");
		if (Date.now() >= snapshot.deadlineAt) throw new CompletionExit("deadline");
	};
	const measureRequest = async (
		input: { system?: string; messages: ModelMessage[] },
		tools: ToolSet | undefined,
	) => {
		const catalogueTokens = await countCatalogue(tools);
		assertActive();
		// History's text renderer excludes native reasoning; projected reasoning
		// is still sent on compatible destinations and consumes the same window.
		let reasoningTokens = 0,
			imageTokens = 0;
		const knownImages = snapshot.steps.flatMap((step) =>
			step.imageEntries.flatMap((entry) => entry.images),
		);
		for (const message of input.messages) {
			if (!Array.isArray(message.content)) continue;
			for (const part of message.content) {
				if (part.type === "reasoning")
					reasoningTokens += estimateTokenCount(part.text);
				if (part.type === "image") {
					const encoded =
						typeof part.image === "string"
							? part.image
							: part.image instanceof Uint8Array
								? Buffer.from(part.image).toString("base64")
								: undefined;
					const known = knownImages.find(
						({ image }) => image.base64 === encoded,
					);
					if (known && Number.isFinite(known.image.estimatedTokens))
						imageTokens += Math.max(0, known.image.estimatedTokens);
				}
			}
		}
		return {
			inputTokens:
				estimateHistoryMessagesTokens(input.messages, estimateTokenCount) +
				estimateTokenCount(input.system ?? "") +
				reasoningTokens,
			catalogueTokens,
			imageTokens,
			capacity: deps.maxModelContext,
			preparedOutput: params.maxOutputTokens ?? params.provider.maxOutputTokens,
		};
	};
	const assertFits = async (
		input: { system?: string; messages: ModelMessage[] },
		tools: ToolSet | undefined,
		output = params.maxOutputTokens ?? params.provider.maxOutputTokens,
	) => {
		const measured = await measureRequest(input, tools);
		if (
			measured.capacity === undefined ||
			!Number.isFinite(measured.capacity) ||
			output === undefined ||
			!Number.isFinite(output) ||
			output <= 0 ||
			measured.inputTokens +
				measured.catalogueTokens +
				measured.imageTokens +
				output +
				CONTEXT_GUARD_MARGIN_TOKENS >
				measured.capacity
		)
			throw new CompletionExit("context_capacity");
	};

	while (true) {
		if (stopped()) {
			outcome = "stopped";
			stopCause = "user_stop";
			break;
		}
		if (externalAbort()) {
			stopCause = externalAbort() ?? "transport_error";
			outcome = stopCause === "transport_error" ? "failed" : "incomplete";
			break;
		}
		if (uncertain()) {
			stopCause = "uncertain_execution";
			break;
		}
		if (Date.now() >= snapshot.deadlineAt) {
			stopCause = "deadline";
			break;
		}
		if (phase === "closing") {
			if (closingAttempted) break;
			closingAttempted = true;
			snapshot.closingSegments.push(policy.segmentId);
		}
		const attemptId = `${policy.segmentId}:attempt:${snapshot.nextAttempt++}`;
		if (params.stepImages) {
			params.stepImages.visionAttempt = {
				canSee: providerCanSeeImages(params.provider),
			};
		}
		const toolsAllowed =
			phase === "working" &&
			(!policy.continuation || resumed || !hasToolOccurrence());
		try {
			const prepared = await policy.forAttempt?.({
				provider: params.provider,
				modelId:
					params.modelId ?? params.provider.modelId ?? params.provider.id,
				phase,
				attemptId,
				toolsAllowed,
				snapshot: clone(snapshot),
			});
			if (prepared === null)
				throw new CompletionExit("incompatible_continuation");
			attemptPolicy = prepared ?? {};
			outboundAttemptId = attemptId;
			const modelChanged =
				params.provider.id !== selectedProvider.id ||
				params.provider.baseUrl !== selectedProvider.baseUrl ||
				params.provider.modelName !== selectedProvider.modelName;
			if (
				toolsAllowed &&
				modelChanged &&
				params.tools &&
				!Object.hasOwn(attemptPolicy, "tools")
			)
				throw new CompletionExit("incompatible_continuation");
		} catch {
			// A Stop (or the deadline) that lands while the attempt is being bound is
			// that, whatever the binding threw: it is not a destination that refused
			// the context.
			const aborted = externalAbort();
			if (aborted === "user_stop") outcome = "stopped";
			else if (aborted === "transport_error") outcome = "failed";
			stopCause = aborted ?? "incompatible_continuation";
			break;
		}
		const effectiveTools = toolsAllowed
			? Object.hasOwn(attemptPolicy, "tools")
				? attemptPolicy.tools
				: params.tools
			: undefined;

		const stepsByNumber = new Map<number, NormalChatContinuationStep>();
		// The steps whose only tool calls are ask cards. Words that lead into a card
		// are not withdrawn by its call: they are settled as activity as soon as the
		// reply calls another tool, else when the attempt ends, as the reply's answer
		// if it paused for the person and as activity otherwise (chat-turn/AGENTS.md,
		// The Pause).
		const heldSteps = new Set<string>();
		let preparedStepNumber = 0;
		let attemptFinished = false;
		let attemptError = false;
		let attemptOver = false;
		let rawError: unknown;
		let attemptCause: NormalChatStopCause | undefined;
		let lastReason: string | null = null;
		let missingUsage = false;
		// Set only after a step's final pre-dispatch check; a settled callback
		// clears it. Capacity before the next dispatch cannot add unknown usage.
		let requestOutstanding = false;
		let firstOutputTimedOut = false;
		const firstOutputController = new AbortController();
		const firstOutputMs =
			phase === "working" ? await deps.firstOutputTimeoutMs?.() : null;
		const firstOutputTimer =
			firstOutputMs && firstOutputMs > 0
				? setTimeout(() => {
						firstOutputTimedOut = true;
						firstOutputController.abort(
							new Error("Timed out waiting for first upstream output"),
						);
					}, firstOutputMs)
				: undefined;
		firstOutputTimer?.unref?.();
		const clearFirstOutputTimeout = () => {
			if (firstOutputTimer) clearTimeout(firstOutputTimer);
		};

		const usage: NormalChatAttemptUsage = {
			turnId: policy.turnId,
			segmentId: policy.segmentId,
			attemptId,
			phase,
			providerId: params.provider.id,
			modelId:
				params.modelId ?? params.provider.modelId ?? params.provider.modelName,
			responseModelId: null,
			inputTokens: null,
			outputTokens: null,
			totalTokens: null,
			complete: false,
		};
		snapshot.usage.push(usage);
		const scope = (
			current: NormalChatContinuationStep,
		): NormalChatOutputScope => ({
			version: 1,
			turnId: policy.turnId,
			segmentId: policy.segmentId,
			attemptId,
			stepId: current.stepId,
			phase,
		});
		const ensureStep = (stepNumber = preparedStepNumber) => {
			let current = stepsByNumber.get(stepNumber);
			if (!current) {
				current = {
					segmentId: policy.segmentId,
					attemptId,
					stepId: `${attemptId}:step:${stepNumber}`,
					phase,
					response: [],
					inserts: [],
					imageEntries: [],
					finished: false,
					toolAttempted: false,
					finishReason: null,
				};
				stepsByNumber.set(stepNumber, current);
				snapshot.steps.push(current);
				if (!streaming) {
					lastScope = scope(current);
					emit(lastScope, { type: "step_start" });
				}
			}
			return current;
		};
		const executionsForStep = (current = ensureStep()) =>
			snapshot.executions.filter(
				(e) => e.stepId === current.stepId && e.attemptId === attemptId,
			);
		const ledger = (
			callId: string,
			toolName: string,
			input: unknown,
			providerExecuted = false,
			current = ensureStep(),
		) => {
			// The first tool occurrence withdraws the step's words, unless it is an
			// ask card: then the step is held. Any other tool withdraws the words of
			// every held step at once, since they can no longer lead into a card.
			if (phase === "working") {
				if (toolName === ASK_USER_TOOL_NAME) {
					if (!current.toolAttempted) heldSteps.add(current.stepId);
				} else {
					for (const step of snapshot.steps)
						if (
							step !== current &&
							step.attemptId === attemptId &&
							heldSteps.delete(step.stepId)
						)
							emit(scope(step), {
								type: "step_settled",
								role: "activity",
								finishReason: step.finishReason,
							});
					if (!current.toolAttempted || heldSteps.delete(current.stepId))
						emit(scope(current), {
							type: "step_settled",
							role: "activity",
							finishReason: null,
						});
				}
			}
			current.toolAttempted = true;
			let entry = executionsForStep(current).find(
				(e) => e.callId === callId && e.toolName === toolName,
			);
			if (!entry) {
				entry = {
					executionId: `${attemptId}:${current.stepId}:${snapshot.executions.length}`,
					turnId: policy.turnId,
					segmentId: policy.segmentId,
					attemptId,
					stepId: current.stepId,
					callId,
					toolName,
					input: clone(input),
					state: providerExecuted ? "uncertain" : "proposed",
					providerExecuted,
					preliminary: false,
				};
				snapshot.executions.push(entry);
			}
			return entry;
		};
		const responseResult = (entry: NormalChatExecution) => {
			if (!entry.modelOutput) return;
			const current = snapshot.steps.find(
				(s) => s.stepId === entry.stepId && s.attemptId === entry.attemptId,
			);
			if (!current) return;
			if (entry.providerExecuted) {
				let assistant = current.response.find((m) => m.role === "assistant");
				if (!assistant) {
					assistant = { role: "assistant", content: [] };
					current.response.unshift(assistant);
				}
				if (
					Array.isArray(assistant.content) &&
					!assistant.content.some(
						(p) => p.type === "tool-result" && p.toolCallId === entry.callId,
					)
				)
					assistant.content.push({
						type: "tool-result",
						toolCallId: entry.callId,
						toolName: entry.toolName,
						output: clone(entry.modelOutput),
						providerOptions: entry.providerOptions,
					});
				return;
			}
			let message = current.response.find((m) => m.role === "tool");
			if (!message) {
				message = { role: "tool", content: [] };
				current.response.push(message);
			}
			if (
				message.role === "tool" &&
				!message.content.some(
					(p) => p.type === "tool-result" && p.toolCallId === entry.callId,
				)
			)
				message.content.push({
					type: "tool-result",
					toolCallId: entry.callId,
					toolName: entry.toolName,
					output: clone(entry.modelOutput),
				});
		};
		const recordCall = (entry: NormalChatExecution) => {
			const current = snapshot.steps.find(
				(s) => s.stepId === entry.stepId && s.attemptId === entry.attemptId,
			);
			if (!current || current.finished) return;
			let message = current.response.find((m) => m.role === "assistant");
			if (!message) {
				message = { role: "assistant", content: [] };
				current.response.unshift(message);
			}
			if (
				message.role === "assistant" &&
				Array.isArray(message.content) &&
				!message.content.some(
					(p) => p.type === "tool-call" && p.toolCallId === entry.callId,
				)
			)
				message.content.push({
					type: "tool-call",
					toolCallId: entry.callId,
					toolName: entry.toolName,
					input: clone(entry.input),
					providerExecuted: entry.providerExecuted,
					providerOptions: entry.providerOptions,
				});
			if (Array.isArray(message.content))
				for (const part of message.content)
					if (part.type === "tool-call" && part.toolCallId === entry.callId) {
						part.input = clone(entry.input);
						part.providerOptions = clone(entry.providerOptions);
					}
		};
		const readBudget = createCompletionReadBudget();
		const tools = buildCompletionTools({
			phase,
			readBudget,
			policy: attemptPolicy,
			snapshot,
			params: { tools: effectiveTools },
			resumed,
			priorExecutions,
			workingDeadlineAt: snapshot.deadlineAt - reserve,
			attemptOver: () => attemptOver,
			stopped,
			ledger,
			recordCall,
			responseResult,
			notify,
			clearFirstOutputTimeout,
			executionsForStep,
			settled: (entry, outcome) => settledCalls.set(entry, outcome),
			failure: (code) => {
				attemptCause = code;
				return new CompletionExit(code);
			},
		});
		const deadline =
			phase === "working" ? snapshot.deadlineAt - reserve : snapshot.deadlineAt;
		const timerController = new AbortController();
		// The engine's own clock aborts with a reason of its own, so a tool that is
		// running when it fires can tell it from a stop or the watchdog
		// (`abortedByTurnDeadline`, read by the tool envelope).
		const timer = setTimeout(
			() => timerController.abort(new TurnDeadlineReason()),
			Math.max(1, deadline - Date.now()),
		);
		timer.unref?.();
		const signal = AbortSignal.any([
			timerController.signal,
			firstOutputController.signal,
			...(params.abortSignal ? [params.abortSignal] : []),
		]);
		// The tool events this attempt has told the consumer about, by tool and call
		// id: a call it announced and never closed is one whose result part the SDK
		// did not deliver (see the end of the attempt).
		const announcedCalls = new Set<string>();
		const closedCalls = new Set<string>();
		const settledCalls = new Map<NormalChatExecution, NormalChatCallOutcome>();
		const callKey = (toolName: string, callId: string) =>
			`${toolName}\u0000${callId}`;
		const blocks = new Map<string, { id: string; index: number }>();
		let blockOrdinal = 0;
		type NativeMetadata = Extract<
			TextStreamPart<ToolSet>,
			{ type: "text-start" }
		>["providerMetadata"];
		const startBlock = (
			id: string,
			kind: "text" | "reasoning",
			metadata?: NativeMetadata,
			current = ensureStep(),
		) => {
			const key = `${current.stepId}:${kind}:${id}`;
			let b = blocks.get(key);
			if (!b) {
				let index = -1;
				if (!current.finished) {
					let assistant = current.response.find((m) => m.role === "assistant");
					if (!assistant) {
						assistant = { role: "assistant", content: [] };
						current.response.unshift(assistant);
					}
					if (!Array.isArray(assistant.content))
						throw new Error("Expected assistant parts");
					index = assistant.content.length;
					assistant.content.push({ type: kind, text: "" });
				}
				b = { id: `${key}:${blockOrdinal++}`, index };
				blocks.set(key, b);
				emit(scope(current), {
					type: "block_start",
					blockId: b.id,
					nativeId: id,
					kind,
					role:
						kind === "reasoning"
							? "activity"
							: phase === "closing"
								? "answer"
								: current.toolAttempted
									? "activity"
									: "provisional",
				});
			}
			if (metadata && !current.finished) {
				const assistant = current.response.find((m) => m.role === "assistant");
				if (assistant && Array.isArray(assistant.content)) {
					const part = assistant.content[b.index];
					if (part?.type === "text" || part?.type === "reasoning")
						part.providerOptions = {
							...part.providerOptions,
							...clone(metadata),
						};
				}
			}
			return b;
		};
		const delta = (
			id: string,
			kind: "text" | "reasoning",
			text: string,
			current = ensureStep(),
		) => {
			const b = startBlock(id, kind, undefined, current);
			const assistant = current.response.find((m) => m.role === "assistant");
			if (!current.finished && assistant && Array.isArray(assistant.content)) {
				const part = assistant.content[b.index];
				if (part?.type === "text" || part?.type === "reasoning")
					part.text += text;
			}
			emit(scope(current), { type: "block_delta", blockId: b.id, text });
		};
		const settleOutputStep = (
			current: NormalChatContinuationStep,
			finishReason: string | null,
		) => {
			emit(scope(current), {
				type: "step_end",
				finishReason,
				toolAttempted: current.toolAttempted,
			});
			const calls = executionsForStep(current);
			if (
				phase === "working" &&
				calls.length > 0 &&
				calls.every((call) => call.toolName === ASK_USER_TOOL_NAME)
			) {
				heldSteps.add(current.stepId);
				return;
			}
			heldSteps.delete(current.stepId);
			emit(scope(current), {
				type: "step_settled",
				role: phase === "closing" ? "answer" : "activity",
				finishReason,
			});
		};
		const finishStep = (event: GenerateTextStepEndEvent<ToolSet>) => {
			requestOutstanding = false;
			receivedUpstreamOutput = true;
			clearFirstOutputTimeout();
			const current = ensureStep(event.stepNumber);
			if (!streaming)
				for (const [i, part] of event.content.entries()) {
					if (part.type === "text" || part.type === "reasoning") {
						const b = startBlock(
							String(i),
							part.type,
							part.providerMetadata,
							current,
						);
						delta(String(i), part.type, part.text, current);
						emit(scope(current), { type: "block_end", blockId: b.id });
					}
				}
			current.toolAttempted ||= event.toolCalls.length > 0;
			// A step's response.messages holds that step's messages only.
			current.response = clone(event.response.messages);
			for (const call of event.toolCalls) {
				const entry = ledger(
					call.toolCallId,
					call.toolName,
					call.input,
					call.providerExecuted === true,
					current,
				);
				if (call.invalid && entry.state === "proposed")
					entry.state = "definitely_not_executed";
			}
			for (const result of event.toolResults) {
				const entry = ledger(
					result.toolCallId,
					result.toolName,
					result.input,
					result.providerExecuted === true,
					current,
				);
				entry.preliminary = result.preliminary === true;
				if (result.providerExecuted && !entry.preliminary) {
					entry.output = clone(result.output);
					entry.state = "succeeded";
					entry.delivered = attemptPolicy.isDelivery?.(entry) ?? false;
				}
			}
			current.finishReason = event.finishReason;
			current.finished = true;
			lastReason = event.finishReason;
			if (phase === "working") {
				snapshot.workingSteps++;
				segmentWorkingSteps++;
			}
			usage.responseModelId = event.response.modelId;
			responseModel = event.response.modelId;
			const mapped = deps.mapUsage(event.usage, event.providerMetadata);
			usage.lastStepInputTokens = mapped.inputTokens;
			const reasoningTokens = event.usage.outputTokenDetails?.reasoningTokens;
			if (reasoningTokens !== undefined)
				usage.reasoningTokens = (usage.reasoningTokens ?? 0) + reasoningTokens;
			for (const key of [
				"cachedInputTokens",
				"cacheHitTokens",
				"cacheMissTokens",
			] as const)
				if (mapped[key] !== undefined)
					usage[key] = (usage[key] ?? 0) + mapped[key];
			missingUsage ||=
				mapped.inputTokens === undefined ||
				mapped.outputTokens === undefined ||
				mapped.totalTokens === undefined;
			usage.inputTokens = addKnown(usage.inputTokens, mapped.inputTokens);
			usage.outputTokens = addKnown(usage.outputTokens, mapped.outputTokens);
			usage.totalTokens = addKnown(usage.totalTokens, mapped.totalTokens);
			if (!streaming) settleOutputStep(current, event.finishReason);
			notify();
		};
		type PreparedInput = { system?: string; messages: ModelMessage[] };
		// We say `system`; the SDK's option is `instructions`.
		const toSdkPrompt = ({ system, ...input }: PreparedInput) => ({
			...input,
			instructions: system,
		});
		let closingInput: PreparedInput | undefined;
		let invocationOutput =
			params.maxOutputTokens ?? params.provider.maxOutputTokens;
		const prepareInput = async (current: NormalChatContinuationStep) => {
			const entries = [
				...snapshot.pendingImageEntries.splice(0),
				...clone(params.stepImages?.drain() ?? []),
			];
			current.imageEntries = clone(entries);
			current.inserts = entries.map((entry) =>
				buildStepImagesMessage(entry.label, entry.images),
			);
			const messages = canonical(contextSteps());
			if (phase === "closing")
				messages.push({ role: "user", content: closingInstruction });
			return project(messages);
		};
		const prepareStep: PrepareStepFunction<ToolSet> = async (options) => {
			if (stopped()) throw new CompletionExit("user_stop");
			if (uncertain()) throw new CompletionExit("uncertain_execution");
			if (Date.now() >= deadline) throw new CompletionExit("deadline");
			preparedStepNumber = options.stepNumber;
			const current = ensureStep(options.stepNumber);
			// Closing's exact projected step-zero input and output cap were fixed
			// before invocation; this step reuses them.
			const input = closingInput
				? clone(closingInput)
				: await prepareInput(current);
			if (closingInput && snapshot.pendingImageEntries.length)
				throw new CompletionExit("context_capacity");
			await assertFits(input, tools, invocationOutput);
			if (Date.now() >= deadline) throw new CompletionExit("deadline");
			if (phase === "working") {
				const measured = await measureRequest(input, tools);
				const output = measured.preparedOutput;
				const originalDestination =
					snapshot.original.providerId === params.provider.id &&
					snapshot.original.providerBaseUrl === params.provider.baseUrl &&
					snapshot.original.modelName === params.provider.modelName;
				const closingMinimum =
					output === undefined
						? Number.NaN
						: originalDestination
							? Math.min(output, 1024)
							: output;
				const framing = estimateHistoryMessagesTokens(
					[
						{ role: "assistant", content: "" },
						{ role: "tool", content: [] },
					],
					estimateTokenCount,
				);
				// Hold proposal-sized framing independently of leases: generated input
				// occurs once, while the call ID occurs in both request and result.
				// Two prepared output budgets plus measured fixed framing define the
				// supported allowance; allocation still checks the actual proposal.
				const terminal =
					2 * (output ?? Number.NaN) +
					measureReadResultFraming({
						callId: "capacity-refusal",
						toolName: "research_web",
						input: {},
					}) +
					estimateTokenCount(
						stableStringify(boundedWebReadFailure("research_web")),
					);
				const room = Math.floor(
					(measured.capacity ?? Number.NaN) -
						measured.inputTokens -
						measured.catalogueTokens -
						measured.imageTokens -
						(output ?? Number.NaN) -
						closingMinimum -
						CONTEXT_GUARD_MARGIN_TOKENS -
						estimateHistoryMessagesTokens(
							[{ role: "user", content: closingInstruction }],
							estimateTokenCount,
						) -
						framing,
				);
				const reserved =
					Number.isFinite(room) && Number.isFinite(terminal)
						? Math.min(Math.max(0, room), terminal)
						: 0;
				readBudget.freeze(
					current.stepId,
					Math.max(0, room - reserved),
					reserved,
				);
			}
			current.observedInput = clone({
				providerId: params.provider.id,
				...input,
			});
			notify();
			// Snapshot callbacks may stop the turn or admit more pictures. Never
			// dispatch the cached input after that invalidates its preflight.
			await assertFits(input, tools, invocationOutput);
			if (closingInput) {
				// notify drains before its callback. Retain anything that callback
				// queued, including during the final await, before rejecting stale input.
				snapshot.pendingImageEntries.push(
					...clone(params.stepImages?.drain() ?? []),
				);
				if (snapshot.pendingImageEntries.length)
					throw new CompletionExit("context_capacity");
			}
			if (Date.now() >= deadline) throw new CompletionExit("deadline");

			assertActive();
			requestOutstanding = true;
			return toSdkPrompt(input);
		};
		try {
			deps.validateTools?.(tools);
			const input =
				phase === "closing"
					? await prepareInput(ensureStep(0))
					: await project(canonical(contextSteps()));
			assertActive();
			if (phase === "closing") {
				closingInput = clone(input);
				const capacity = deps.maxModelContext;
				const output = invocationOutput;
				if (
					capacity !== undefined &&
					Number.isFinite(capacity) &&
					output !== undefined &&
					Number.isFinite(output) &&
					snapshot.original.providerId === params.provider.id &&
					snapshot.original.providerBaseUrl === params.provider.baseUrl &&
					snapshot.original.modelName === params.provider.modelName
				) {
					const measured = await measureRequest(input, undefined);
					const room = Math.floor(
						capacity -
							measured.inputTokens -
							measured.imageTokens -
							CONTEXT_GUARD_MARGIN_TOKENS,
					);
					if (room < Math.min(output, 1024))
						throw new CompletionExit("context_capacity");
					invocationOutput = Math.min(output, room);
				}
			}
			await assertFits(input, tools, invocationOutput);
			const request = {
				model: deps.model,
				...toSdkPrompt(input),
				tools,
				...(phase === "working"
					? {
							toolChoice: params.toolChoice,
							stopWhen: [
								...(Array.isArray(deps.stopWhen)
									? deps.stopWhen
									: deps.stopWhen
										? [deps.stopWhen]
										: []),
								() => {
									if (uncertain() || attemptCause === "uncertain_execution") {
										attemptCause = "uncertain_execution";
										return true;
									}
									if (Date.now() >= deadline) {
										attemptCause = "deadline";
										return true;
									}
									if (readBudget.exhausted) {
										attemptCause = "context_capacity";
										return true;
									}
									return segmentWorkingSteps >= (params.maxToolSteps ?? 20);
								},
							],
						}
					: {}),
				prepareStep,
				maxOutputTokens: invocationOutput,
				...resolveModelCallSampling(params.provider),
				providerOptions: deps.providerOptions,
				maxRetries: 0,
				abortSignal: signal,
				headers: params.headers,
				repairToolCall: toolCallRepairFunction,
				onStepEnd: finishStep,
			};
			if (streaming) {
				const result = streamText({ ...request, onError: () => {} });
				let streamStepNumber = -1;
				for await (const part of result.stream) {
					if (
						part.type === "text-start" ||
						part.type === "text-delta" ||
						part.type === "reasoning-start" ||
						part.type === "reasoning-delta" ||
						part.type === "tool-input-start" ||
						part.type === "tool-call" ||
						part.type === "tool-result"
					)
						receivedUpstreamOutput = true;
					if (part.type === "start-step") {
						streamStepNumber++;
						const current = ensureStep(streamStepNumber);
						lastScope = scope(current);
						emit(lastScope, { type: "step_start" });
					}
					const sourceStep = () => ensureStep(Math.max(0, streamStepNumber));
					if (part.type === "finish-step")
						settleOutputStep(sourceStep(), part.finishReason);
					if (
						part.type === "text-delta" ||
						part.type === "reasoning-delta" ||
						part.type === "tool-input-start"
					)
						clearFirstOutputTimeout();
					if (part.type === "text-start" || part.type === "reasoning-start")
						startBlock(
							part.id,
							part.type === "text-start" ? "text" : "reasoning",
							part.providerMetadata,
							sourceStep(),
						);
					if (part.type === "text-delta" || part.type === "reasoning-delta") {
						startBlock(
							part.id,
							part.type === "text-delta" ? "text" : "reasoning",
							part.providerMetadata,
							sourceStep(),
						);
						delta(
							part.id,
							part.type === "text-delta" ? "text" : "reasoning",
							part.text,
							sourceStep(),
						);
						if (part.type === "reasoning-delta")
							yield { type: "reasoning_delta", text: part.text };
						else if (phase === "closing")
							yield { type: "text_delta", text: part.text };
					}
					if (part.type === "text-end" || part.type === "reasoning-end") {
						const b = startBlock(
							part.id,
							part.type === "text-end" ? "text" : "reasoning",
							part.providerMetadata,
							sourceStep(),
						);
						emit(scope(sourceStep()), { type: "block_end", blockId: b.id });
						// Native IDs may be reused after end within the same step.
						blocks.delete(
							`${sourceStep().stepId}:${part.type === "text-end" ? "text" : "reasoning"}:${part.id}`,
						);
					}
					if (part.type === "tool-input-start") {
						ledger(
							part.id,
							part.toolName,
							undefined,
							part.providerExecuted,
							sourceStep(),
						);
					}
					if (part.type === "tool-call") {
						const entry = ledger(
							part.toolCallId,
							part.toolName,
							part.input,
							part.providerExecuted,
							sourceStep(),
						);
						entry.input = clone(part.input);
						entry.providerOptions = clone(part.providerMetadata);
						recordCall(entry);
						if (part.invalid && entry.state === "proposed")
							entry.state = "definitely_not_executed";
						if (tools && !Object.hasOwn(tools, part.toolName))
							droppedToolCalls++;
						else {
							announcedCalls.add(callKey(part.toolName, part.toolCallId));
							yield {
								type: "tool_call",
								callId: part.toolCallId,
								toolName: part.toolName,
								input: part.input,
							};
						}
					}
					if (part.type === "tool-result") {
						const entry = ledger(
							part.toolCallId,
							part.toolName,
							part.input,
							part.providerExecuted,
							sourceStep(),
						);
						entry.preliminary = part.preliminary === true;
						if (part.providerExecuted) entry.output = clone(part.output);
						if (part.providerExecuted && !part.preliminary) {
							entry.output = clone(part.output);
							entry.providerOptions = clone(part.providerMetadata);
							entry.modelOutput = effectiveTools?.[part.toolName]?.toModelOutput
								? await effectiveTools[part.toolName].toModelOutput?.({
										toolCallId: part.toolCallId,
										input: part.input,
										output: part.output,
									})
								: typeof part.output === "string"
									? { type: "text", value: part.output }
									: { type: "json", value: (part.output ?? null) as JSONValue };
							entry.state = "succeeded";
							entry.delivered = attemptPolicy.isDelivery?.(entry) ?? false;
							responseResult(entry);
							notify();
						}
						if (!tools || Object.hasOwn(tools, part.toolName)) {
							closedCalls.add(callKey(part.toolName, part.toolCallId));
							yield {
								type: "tool_result",
								callId: part.toolCallId,
								toolName: part.toolName,
								output: part.output,
							};
						}
					}
					if (part.type === "tool-error") {
						const entry = ledger(
							part.toolCallId,
							part.toolName,
							part.input,
							part.providerExecuted,
							sourceStep(),
						);
						if (entry.state === "dispatched") entry.state = "uncertain";
						if (!tools || Object.hasOwn(tools, part.toolName)) {
							closedCalls.add(callKey(part.toolName, part.toolCallId));
							yield {
								type: "tool_error",
								callId: part.toolCallId,
								toolName: part.toolName,
								error: String(part.error),
							};
						}
					}
					if (part.type === "error") {
						attemptError = true;
						throw part.error;
					}
					if (part.type === "abort") {
						attemptError = true;
						throw signal.reason;
					}
					if (part.type === "finish") {
						attemptFinished = true;
						finalFinish = part.finishReason;
						lastReason = part.finishReason;
						usage.complete =
							!missingUsage &&
							usage.inputTokens !== null &&
							usage.outputTokens !== null &&
							usage.totalTokens !== null;
					}
				}
			} else {
				const result = await generateText(request);
				finalFinish = result.finishReason;
				lastReason = result.finishReason;
				attemptFinished = true;
				usage.complete =
					!missingUsage &&
					usage.inputTokens !== null &&
					usage.outputTokens !== null &&
					usage.totalTokens !== null;
			}
		} catch (error) {
			attemptOver = true;
			if (
				error instanceof CompletionExit &&
				error.causeCode === "context_capacity" &&
				!requestOutstanding &&
				!missingUsage
			) {
				// Only this local capacity rejection proves the next request never
				// went out. Known settled totals (or pre-dispatch zero) stay known.
				usage.inputTokens ??= 0;
				usage.outputTokens ??= 0;
				usage.totalTokens ??= 0;
				usage.complete = true;
			}
			attemptError = true;
			rawError = firstOutputTimedOut
				? new Error("Timed out waiting for first upstream output")
				: error;
			attemptCause =
				error instanceof CompletionExit
					? error.causeCode
					: stopped()
						? "user_stop"
						: timerController.signal.aborted
							? "deadline"
							: "transport_error";
		} finally {
			clearTimeout(timer);
			clearFirstOutputTimeout();
			notify();
		}
		if (timerController.signal.aborted && !stopped()) {
			attemptError = true;
			attemptCause = "deadline";
		}
		if (firstOutputTimedOut) {
			attemptError = true;
			attemptCause = "transport_error";
			rawError = new Error("Timed out waiting for first upstream output");
		}
		// The SDK closes its stream the moment the signal aborts and drops what was
		// still on its way, the result part of a call it cut off among it, while the
		// call settled after that as a failure (a read-only call the working deadline
		// cut off). The consumer's row for the call is "running" until an event says
		// how it ended, and a reply saved with a row still running gets no follow-up
		// chips, so the engine closes the call itself: only for a call it announced,
		// that settled as failed, and whose result the SDK did not deliver.
		if (streaming)
			for (const entry of snapshot.executions) {
				const key = callKey(entry.toolName, entry.callId);
				if (
					entry.attemptId !== attemptId ||
					entry.state !== "failed" ||
					!announcedCalls.has(key) ||
					closedCalls.has(key)
				)
					continue;
				closedCalls.add(key);
				yield {
					type: "tool_result",
					callId: entry.callId,
					toolName: entry.toolName,
					output: entry.output,
				};
			}
		// A Stop closes the stream the same way, and every row is closed for it: a
		// call that ended before the Stop with its own result, and one it cut off,
		// or that never started, as stopped. Events only: the execution keeps its
		// state, so nothing is run, asked or replayed differently.
		if (streaming && stopped())
			for (const entry of snapshot.executions) {
				const key = callKey(entry.toolName, entry.callId);
				if (
					entry.attemptId !== attemptId ||
					!announcedCalls.has(key) ||
					closedCalls.has(key)
				)
					continue;
				closedCalls.add(key);
				const call = { callId: entry.callId, toolName: entry.toolName };
				const outcome =
					settledCalls.get(entry) ??
					(entry.providerExecuted && entry.state === "succeeded"
						? { ok: true as const, output: entry.output }
						: { ok: false as const, error: "user_stop" });
				yield outcome.ok
					? { type: "tool_result", ...call, output: outcome.output }
					: { type: "tool_error", ...call, error: String(outcome.error) };
			}
		if (streaming && !stopped())
			for (const entry of snapshot.executions) {
				const key = callKey(entry.toolName, entry.callId);
				if (
					entry.attemptId !== attemptId ||
					entry.state !== "proposed" ||
					entry.providerExecuted ||
					!announcedCalls.has(key) ||
					closedCalls.has(key)
				)
					continue;
				closedCalls.add(key);
				yield {
					type: "tool_error",
					callId: entry.callId,
					toolName: entry.toolName,
					error: CALL_NOT_STARTED_ERROR,
				};
			}
		// A callback can finish a step before its stream parts are consumed. Keep its ID stable.
		const finalStep = snapshot.steps
			.filter((s) => s.attemptId === attemptId)
			.at(-1);
		const finalText = finalStep ? stepWords(finalStep) : "";
		stopCause =
			externalAbort() ??
			(stopped()
				? "user_stop"
				: uncertain()
					? "uncertain_execution"
					: (attemptCause ?? cause(lastReason)));
		const paused = snapshot.executions.some(
			(e) =>
				e.segmentId === policy.segmentId &&
				e.toolName === ASK_USER_TOOL_NAME &&
				e.state === "succeeded" &&
				isAskPauseOutput(e.output),
		);
		const natural =
			attemptFinished &&
			!attemptError &&
			lastReason === "stop" &&
			finalStep?.finished &&
			!finalStep.toolAttempted &&
			hasVisibleCharacter(sanitizeNormalChatAnswer(finalText));
		// The words that lead into the card are the reply's when the attempt pauses
		// for the person, which the branch below takes only when nothing stopped it:
		// the step that asked, and the steps right before it whose only calls were
		// cards the app refused. The words of every other held step were a remark.
		const askedIn =
			paused && !stopped() && !externalAbort()
				? snapshot.executions.find(
						(e) =>
							e.attemptId === attemptId &&
							e.segmentId === policy.segmentId &&
							e.toolName === ASK_USER_TOOL_NAME &&
							e.state === "succeeded" &&
							isAskPauseOutput(e.output),
					)?.stepId
				: undefined;
		const attemptSteps = snapshot.steps.filter(
			(s) => s.attemptId === attemptId,
		);
		const leadIn: NormalChatContinuationStep[] = [];
		for (
			let i = attemptSteps.findIndex((s) => s.stepId === askedIn);
			i >= 0 && heldSteps.has(attemptSteps[i].stepId);
			i--
		)
			leadIn.unshift(attemptSteps[i]);
		for (const step of attemptSteps)
			if (heldSteps.has(step.stepId))
				emit(scope(step), {
					type: "step_settled",
					role: leadIn.includes(step) ? "answer" : "activity",
					finishReason: step.finishReason,
				});
		heldSteps.clear();
		// These facts describe this attempt, never the later closing attempt.
		usage.safeStopCause = stopped()
			? "user_stop"
			: paused
				? "ask_pause"
				: stopCause;
		usage.outcome = stopped()
			? "stopped"
			: paused
				? "paused"
				: natural
					? "answered"
					: attemptError && stopCause === "transport_error"
						? "failed"
						: "incomplete";
		notify();
		if (stopped()) {
			outcome = "stopped";
			stopCause = "user_stop";
			break;
		}
		if (externalAbort() && !stopped()) {
			outcome = stopCause === "transport_error" ? "failed" : "incomplete";
			break;
		}
		if (paused) {
			// Saved as the reply's own words, as a natural stop's are.
			const words = joinAnswerSteps(leadIn.map(stepWords));
			if (streaming && hasVisibleCharacter(sanitizeNormalChatAnswer(words)))
				yield { type: "text_delta", text: words };
			outcome = "paused";
			stopCause = "ask_pause";
			break;
		}
		if (uncertain() || stopCause === "uncertain_execution") {
			stopCause = "uncertain_execution";
			break;
		}
		if (stopCause === "content_filter") break;
		if (
			attemptError &&
			phase === "working" &&
			hasToolOccurrence() &&
			(stopCause === "transport_error" || stopCause === "deadline") &&
			Date.now() < snapshot.deadlineAt
		) {
			// Settled evidence can cross providers; operations never do. The one
			// closing allowance is consumed at the destination with tools disabled.
			const fallback = await resolveFallback(rawError);
			if (externalAbort()) continue;
			if (fallback && Date.now() < snapshot.deadlineAt) {
				// What the dead provider wrote stays in the journal; the destination is
				// sent its completed steps and its settled calls, not its unfinished turn.
				for (const step of snapshot.steps)
					if (step.attemptId === attemptId) step.fromFailedProvider = true;
				params = {
					...params,
					provider: fallback.provider,
					modelId: fallback.modelId,
				};
				deps = fallback.dependencies;
				responseModel = params.provider.modelName;
				workingCause = stopCause;
				phase = "closing";
				continue;
			}
		}
		if (
			attemptError &&
			phase === "working" &&
			!hasToolOccurrence() &&
			(stopCause === "transport_error" || stopCause === "deadline") &&
			Date.now() < snapshot.deadlineAt - reserve
		) {
			const fallback = await resolveFallback(rawError);
			if (externalAbort()) continue;
			if (Date.now() >= snapshot.deadlineAt - reserve) {
				workingCause = "deadline";
				phase = "closing";
				continue;
			}
			if (fallback) {
				for (const step of snapshot.steps)
					if (step.attemptId === attemptId)
						step.responseExcludedFromContext = true;
				params = {
					...params,
					provider: fallback.provider,
					modelId: fallback.modelId,
				};
				deps = fallback.dependencies;
				responseModel = params.provider.modelName;
				continue;
			}
			if (stopCause === "transport_error" && !receivedUpstreamOutput) {
				// One bounded working retry preserves the original tool-enabled task.
				// A second unreachable request is a failure, not a tools-off answer.
				if (
					!workingRetryAttempted &&
					!externalAbort() &&
					Date.now() < snapshot.deadlineAt - reserve
				) {
					workingRetryAttempted = true;
					continue;
				}
				outcome = "failed";
				break;
			}
		}

		if (natural) {
			emit(
				{ ...lastScope, stepId: finalStep.stepId },
				{ type: "step_settled", role: "answer", finishReason: "stop" },
			);
			if (streaming && phase === "working")
				yield { type: "text_delta", text: finalText };
			outcome = "answered";
			stopCause = "natural_stop";
			break;
		}
		const lastExecution = snapshot.executions
			.filter((e) => e.segmentId === policy.segmentId)
			.at(-1);
		const deliveryStepIndex = lastExecution
			? snapshot.steps.findIndex(
					(s) =>
						s.stepId === lastExecution.stepId &&
						s.attemptId === lastExecution.attemptId,
				)
			: -1;
		const laterUnfinishedWork =
			deliveryStepIndex < 0 ||
			snapshot.steps
				.slice(deliveryStepIndex + 1)
				.some(
					(s) =>
						s.segmentId === policy.segmentId &&
						(!s.finished || s.finishReason !== "stop" || s.toolAttempted),
				);
		if (
			phase === "working" &&
			lastExecution?.state === "succeeded" &&
			lastExecution.delivered === true &&
			!laterUnfinishedWork
		) {
			outcome = "delivered";
			break;
		}
		if (
			phase === "closing" ||
			(stopCause === "context_capacity" &&
				!(
					receivedUpstreamOutput ||
					hasToolOccurrence() ||
					(resumed && snapshot.steps.some((step) => step.response.length > 0))
				)) ||
			stopCause === "incompatible_continuation" ||
			Date.now() >= snapshot.deadlineAt
		) {
			if (attemptError && stopCause === "transport_error") outcome = "failed";
			break;
		}
		workingCause =
			finalStep?.toolAttempted && !attemptCause
				? segmentWorkingSteps >= (params.maxToolSteps ?? 20)
					? "tool_budget"
					: "stagnation"
				: stopCause;
		phase = "closing";
	}
	if (!closingAttempted) workingCause = stopCause;
	const lastSettledExecution = snapshot.executions
		.filter((entry) => entry.segmentId === policy.segmentId)
		.at(-1);
	if (
		outcome === "failed" &&
		!uncertain() &&
		lastSettledExecution?.state === "succeeded" &&
		lastSettledExecution.delivered
	)
		outcome = "delivered";
	const completion: NormalChatCompletion = {
		version: 1,
		turnId: policy.turnId,
		segmentId: policy.segmentId,
		phase,
		outcome,
		stopCause,
		workingStopCause: workingCause,
		closingAttempted,
	};
	snapshot.completion = completion;
	emit({ ...lastScope, phase }, { type: "completion", completion });
	notify();
	const aggregate = aggregateUsage(
		snapshot.usage.filter((entry) => entry.segmentId === policy.segmentId),
	);
	yield { type: "usage", usage: aggregate };
	yield {
		type: "finish",
		droppedToolCalls,
		stepCount: segmentWorkingSteps,
		finishReason: finalFinish,
		rawFinishReason: undefined,
		model: deps.metadata(responseModel),
	};
	return {
		text: segmentAnswer(),
		finishReason: finalFinish,
		usage: aggregate,
		model: deps.metadata(responseModel),
		completion,
		continuation: snapshot,
	};
}
/** A step's words: the text parts of its assistant messages, as the model wrote them. */
function stepWords(step: NormalChatContinuationStep): string {
	return step.response
		.filter((m) => m.role === "assistant")
		.flatMap((m) =>
			typeof m.content === "string"
				? [m.content]
				: m.content.filter((p) => p.type === "text").map((p) => p.text),
		)
		.join("");
}
function addKnown(total: number | null, value: number | undefined) {
	return value === undefined ? total : (total ?? 0) + value;
}
function aggregateUsage(
	usage: NormalChatAttemptUsage[],
): NormalChatModelRunUsage {
	const sum = (key: "inputTokens" | "outputTokens" | "totalTokens") =>
		usage.some((u) => u[key] === null || !u.complete)
			? undefined
			: usage.reduce((n, u) => n + (u[key] ?? 0), 0);
	return {
		inputTokens: sum("inputTokens"),
		outputTokens: sum("outputTokens"),
		totalTokens: sum("totalTokens"),
		lastStepInputTokens: usage.at(-1)?.lastStepInputTokens,
		...Object.fromEntries(
			(
				[
					"reasoningTokens",
					"cachedInputTokens",
					"cacheHitTokens",
					"cacheMissTokens",
				] as const
			)
				.filter((key) => usage.some((u) => u[key] !== undefined))
				.map((key) => [key, usage.reduce((n, u) => n + (u[key] ?? 0), 0)]),
		),
	};
}
