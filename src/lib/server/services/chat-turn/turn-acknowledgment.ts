import { z } from "zod";
import {
	isTurnAcknowledgmentIntentClass,
	TURN_ACKNOWLEDGMENT_INTENT_CLASSES,
	type TurnAcknowledgmentIntentClass,
} from "$lib/response-activity-types";
import { parseJsonWithEnvelopeExtraction } from "../memory-judge/schema";
import type { JsonControlResponseSchema } from "../normal-chat-control-model";
import { callShortLocalControlModel } from "./short-local-text";

/**
 * P2 (ADR-0056) — instant turn acknowledgment.
 *
 * One content-relevant line within ~1s of send, so an unexplained wait
 * becomes an explained one. This is pure enrichment on top of P1's
 * deterministic spine: it is fired in parallel with the turn (never
 * awaited on the critical path), bounded by a hard timeout, capped to a
 * small number of concurrent calls, and degrades silently to nothing on
 * any failure — the spine (context-preparing / drafting-answer) keeps
 * showing exactly as it does today.
 *
 * The control model CLASSIFIES; it never authors user-facing prose. It
 * returns a closed intent class plus, optionally, a short phrase copied
 * verbatim from the user's own message. The verbatim rule is enforced
 * here, server-side, by re-slicing the exact substring out of the
 * original message — never trusting the model's own copy of it — and the
 * class is validated against the same closed enum the client uses to pick
 * a localized template (src/lib/types.ts). The model never decides what
 * text the user sees, only which of six known classes applies and which
 * span of their own message names the subject.
 */

/** Hard timeout for the control call. Never on the critical path — the turn's
 * first token must never wait for this. The local reasoning model cannot answer
 * this inside the old 800 ms Qwen budget, so allow a few seconds while the
 * turn's own context is still being assembled. */
export const TURN_ACKNOWLEDGMENT_TIMEOUT_MS = 4000;

/** A tiny JSON payload ({"intentClass":"...","topic":"..."}); no reasoning
 * (thinkingMode "off"), so this is generous headroom, not a real budget. */
const TURN_ACKNOWLEDGMENT_MAX_TOKENS = 150;

// Verified on the box (architecture-deepening-slices.md §0): the control
// model shares a local vLLM at --max-num-seqs 4 with the memory judge,
// consolidation, and context summarizer, and is the chat model for one of
// six users. This call must be best-effort with a hard concurrency cap and
// must never queue behind a full instance — so a cap miss returns `null`
// immediately, with no network attempt at all, rather than waiting for a
// slot. Kept small (well under the instance's total capacity) so this
// enrichment can never itself become the contention it exists to avoid.
export const MAX_CONCURRENT_TURN_ACKNOWLEDGMENT_CALLS = 2;

const TURN_ACKNOWLEDGMENT_SYSTEM_PROMPT = `Classify the user's message and, if possible, extract its topic. Respond with strict JSON only, matching exactly: {"intentClass": one of "research" | "code" | "write" | "analyze" | "plan" | "chat", "topic": a short phrase, or omit the field}.

intentClass meanings:
- research: looking up facts, current information, prices, availability, or comparisons
- code: programming, debugging, or technical implementation
- write: drafting, composing, or creative writing
- analyze: reviewing, explaining, comparing, or reasoning about something
- plan: planning, organizing, or scheduling
- chat: greetings, small talk, or anything that does not clearly fit the above

topic rules (critical — this is checked mechanically, not just requested):
- Copy the topic phrase EXACTLY, character for character, from the user's message. Never translate, paraphrase, summarize, or invent it.
- Keep it short: 2-8 words naming the specific subject, not a full sentence.
- Omit the "topic" field entirely if no short exact phrase names a clear subject.
- Respond in this exact JSON shape no matter what language the user's message is written in.`;

const TURN_ACKNOWLEDGMENT_JSON_SCHEMA: JsonControlResponseSchema = {
	name: "turn_acknowledgment",
	strict: true,
	schema: {
		type: "object",
		additionalProperties: false,
		required: ["intentClass"],
		properties: {
			intentClass: {
				type: "string",
				enum: [...TURN_ACKNOWLEDGMENT_INTENT_CLASSES],
			},
			topic: { type: "string" },
		},
	},
};

const turnAcknowledgmentResponseSchema = z.object({
	intentClass: z.enum(TURN_ACKNOWLEDGMENT_INTENT_CLASSES),
	topic: z.string().optional(),
});

export type TurnAcknowledgment = {
	intentClass: TurnAcknowledgmentIntentClass;
	topic?: string;
};

export type ResolveTurnAcknowledgmentParams = {
	userId: string;
	conversationId: string;
	message: string;
	/** Ties the control call to the turn's lifetime (e.g. client disconnect); combined with the hard timeout above, not a substitute for it. */
	signal?: AbortSignal;
};

/**
 * The honesty rule: `candidate` survives only when it is a case-insensitive
 * verbatim substring of `message`. On a match, the substring is re-sliced
 * from the ORIGINAL message (not the model's own copy of it) so the result
 * is guaranteed byte-for-byte identical to what the user actually typed,
 * regardless of any casing/whitespace drift the model introduced.
 */
export function extractVerbatimTopic(
	candidate: string | undefined,
	message: string,
): string | undefined {
	const trimmed = candidate?.trim();
	if (!trimmed) return undefined;
	const index = message.toLowerCase().indexOf(trimmed.toLowerCase());
	if (index === -1) return undefined;
	return message.slice(index, index + trimmed.length);
}

function parseTurnAcknowledgmentResponse(
	rawText: string,
): { intentClass: TurnAcknowledgmentIntentClass; topic?: string } | null {
	const data = parseJsonWithEnvelopeExtraction(rawText, "intentClass");
	if (!data) return null;
	const result = turnAcknowledgmentResponseSchema.safeParse(data);
	if (!result.success) return null;
	// Belt-and-suspenders: the schema's z.enum already restricts this, but
	// route it through the same shared guard the client uses so there is
	// exactly one definition of "valid class" across server and client.
	if (!isTurnAcknowledgmentIntentClass(result.data.intentClass)) return null;
	return result.data;
}

/**
 * Resolve an instant acknowledgment for a turn's opening message. Best-effort
 * end to end: never throws, never queues behind a full control-model
 * instance, and returns `null` on cap miss, timeout, malformed output, an
 * invalid class, or any other failure — callers treat `null` exactly like
 * "no acknowledgment fired" and fall back to the existing spine in silence.
 */
export async function resolveTurnAcknowledgment(
	params: ResolveTurnAcknowledgmentParams,
): Promise<TurnAcknowledgment | null> {
	const message = params.message.trim();
	if (!message) return null;

	// The control-model call, its ADR-0047 cost accounting, the hard timeout,
	// and the concurrency cap all live in the shared short-local-text seam now.
	// This path keeps only its own contract: the JSON classification schema and
	// the verbatim-topic honesty rule.
	const result = await callShortLocalControlModel({
		message,
		modelId: "model2",
		feature: "turn_acknowledgment",
		userId: params.userId,
		conversationId: params.conversationId,
		systemPrompt: TURN_ACKNOWLEDGMENT_SYSTEM_PROMPT,
		thinkingMode: "off",
		temperature: 0,
		maxTokens: TURN_ACKNOWLEDGMENT_MAX_TOKENS,
		jsonSchema: TURN_ACKNOWLEDGMENT_JSON_SCHEMA,
		timeoutMs: TURN_ACKNOWLEDGMENT_TIMEOUT_MS,
		maxConcurrent: MAX_CONCURRENT_TURN_ACKNOWLEDGMENT_CALLS,
		signal: params.signal,
	});
	if (!result) return null;

	const parsed = parseTurnAcknowledgmentResponse(result.text);
	if (!parsed) return null;

	const topic = extractVerbatimTopic(parsed.topic, message);
	return topic
		? { intentClass: parsed.intentClass, topic }
		: { intentClass: parsed.intentClass };
}
