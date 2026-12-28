import { createHash } from "node:crypto";
import type { JSONValue } from "@ai-sdk/provider";
import type { ToolResultOutput } from "@ai-sdk/provider-utils";
import type { ModelMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { estimateTokenCount } from "$lib/utils/tokens";
import { estimateHistoryMessagesTokens } from "../chat-turn/conversation-history";
import { deriveToolResultDigest } from "../normal-chat-tools/tool-result-digest";
import {
	buildContextGuardPrepareStep,
	CONTEXT_GUARD_MARGIN_TOKENS,
} from "./context-guard";

// The line the guard writes when it shrinks a step: content-free, one per
// shrink, so a turn that had to give up payload can be found in the logs
// without grepping messages out of them.
const TRUNCATED_SUFFIX = "\n\n[truncated to fit the context window]";
const OMITTED_RESULT_TEXT =
	"Result omitted: it was too large for this step's context window.";

type ContextGuardPrepareStep = NonNullable<
	ReturnType<typeof buildContextGuardPrepareStep>
>;
type StepOptions = Parameters<ContextGuardPrepareStep>[0];

const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

beforeEach(() => {
	warnSpy.mockClear();
});

afterEach(() => {
	warnSpy.mockClear();
});

function guardFor(input: {
	maxModelContext?: number;
	maxOutputTokens?: number;
	systemPromptTokens?: number;
}): ContextGuardPrepareStep {
	const guard = buildContextGuardPrepareStep(input);
	if (!guard) throw new Error("expected a context guard");
	return guard;
}

function stepOptions(messages: ModelMessage[], stepNumber = 0): StepOptions {
	return {
		messages,
		stepNumber,
		steps: [],
		model: {} as StepOptions["model"],
		initialMessages: messages,
		responseMessages: [],
		instructions: undefined,
		initialInstructions: undefined,
		toolsContext: {},
		runtimeContext: {},
	};
}

async function runGuard(
	guard: ContextGuardPrepareStep,
	messages: ModelMessage[],
	stepNumber = 0,
) {
	return await guard(stepOptions(messages, stepNumber));
}

type GuardResult = Awaited<ReturnType<typeof runGuard>>;

function shrunkMessages(result: GuardResult): ModelMessage[] {
	if (!result?.messages) {
		throw new Error("expected the guard to shrink the step");
	}
	return result.messages;
}

function promptTokens(
	messages: ModelMessage[],
	systemPromptTokens = 0,
): number {
	return (
		estimateHistoryMessagesTokens(messages, estimateTokenCount) +
		systemPromptTokens
	);
}

function requiredTokens(
	messages: ModelMessage[],
	maxOutputTokens: number,
	systemPromptTokens = 0,
): number {
	return (
		promptTokens(messages, systemPromptTokens) +
		maxOutputTokens +
		CONTEXT_GUARD_MARGIN_TOKENS
	);
}

function toolResultMessage(
	toolCallId: string,
	payload: JSONValue,
): ModelMessage {
	return {
		role: "tool",
		content: [
			{
				type: "tool-result",
				toolCallId,
				toolName: "files",
				output: { type: "json", value: payload },
			},
		],
	};
}

function textToolResultMessage(toolCallId: string, text: string): ModelMessage {
	return {
		role: "tool",
		content: [
			{
				type: "tool-result",
				toolCallId,
				toolName: "read",
				output: { type: "text", value: text },
			},
		],
	};
}

/**
 * A listing whose `results` array is far larger than any step can carry, with
 * the shape the files tool returns (`message` plus `results`), so
 * `deriveToolResultDigest` has something to say about it.
 */
function hugeListingPayload(label: string, itemCount: number) {
	return {
		success: true,
		name: "files",
		action: "list",
		message: `${label} contains ${itemCount} items (newest first, showing 1-50).`,
		results: Array.from({ length: itemCount }, (_, index) => ({
			name: `${label}-${index}.txt`,
			path: `/Documents/${label}/${index}.txt`,
			mtime: "2026-11-04T18:42:00.000Z",
		})),
	};
}

function digestFor(payload: unknown): string {
	const digest = deriveToolResultDigest(payload);
	expect(digest).not.toBeNull();
	return `${digest}${TRUNCATED_SUFFIX}`;
}

/** The tool message exactly as the guard should leave it after replacing it. */
function replacedToolResult(message: ModelMessage, text: string): ModelMessage {
	if (message.role !== "tool") throw new Error("expected a tool message");
	return {
		...message,
		content: message.content.map((part) =>
			part.type === "tool-result"
				? { ...part, output: { type: "text" as const, value: text } }
				: part,
		),
	};
}

describe("buildContextGuardPrepareStep", () => {
	it("cannot guard without both numbers", () => {
		expect(CONTEXT_GUARD_MARGIN_TOKENS).toBe(4_096);
		expect(buildContextGuardPrepareStep({})).toBeUndefined();
		expect(
			buildContextGuardPrepareStep({ maxModelContext: 32_000 }),
		).toBeUndefined();
		expect(
			buildContextGuardPrepareStep({ maxOutputTokens: 1_024 }),
		).toBeUndefined();
	});

	it("leaves a step that fits untouched", async () => {
		const messages: ModelMessage[] = [
			{ role: "user", content: "Show me the files in Documents." },
			toolResultMessage("call-1", hugeListingPayload("documents", 10)),
		];
		const maxOutputTokens = 1_024;
		const maxModelContext = requiredTokens(messages, maxOutputTokens) + 1_000;
		const guard = guardFor({ maxModelContext, maxOutputTokens });
		const snapshot = structuredClone(messages);

		await expect(runGuard(guard, messages)).resolves.toBeUndefined();
		expect(messages).toEqual(snapshot);
		expect(warnSpy).not.toHaveBeenCalled();
	});

	it("counts the system prompt in what a step must carry", async () => {
		const messages: ModelMessage[] = [
			{
				role: "user",
				content: Array.from(
					{ length: 2_000 },
					() => "alpha bravo charlie",
				).join(" "),
			},
		];
		const maxOutputTokens = 512;
		// Room for the message, but not for the message and a 1,400-token
		// system prompt.
		const maxModelContext = requiredTokens(messages, maxOutputTokens) + 1_200;

		const withoutSystem = guardFor({
			maxModelContext,
			maxOutputTokens,
			systemPromptTokens: 0,
		});
		await expect(runGuard(withoutSystem, messages)).resolves.toBeUndefined();

		const withSystem = guardFor({
			maxModelContext,
			maxOutputTokens,
			systemPromptTokens: 1_400,
		});
		const after = shrunkMessages(await runGuard(withSystem, messages));
		expect(requiredTokens(after, maxOutputTokens, 1_400)).toBeLessThanOrEqual(
			maxModelContext,
		);
	});

	it("replaces one huge tool result with its digest so the step fits", async () => {
		const payload = hugeListingPayload("large", 2_000);
		const messages: ModelMessage[] = [
			{ role: "user", content: "List everything in /Documents." },
			toolResultMessage("call-1", payload),
		];
		const maxOutputTokens = 1_024;
		const maxModelContext = 16_384;
		expect(requiredTokens(messages, maxOutputTokens)).toBeGreaterThan(
			maxModelContext,
		);

		const after = shrunkMessages(
			await runGuard(guardFor({ maxModelContext, maxOutputTokens }), messages),
		);

		expect(after[1]).toEqual(
			replacedToolResult(messages[1], digestFor(payload)),
		);
		expect(requiredTokens(after, maxOutputTokens)).toBeLessThanOrEqual(
			maxModelContext,
		);
		// The caller's messages are never mutated.
		expect(messages[1]).toEqual(toolResultMessage("call-1", payload));
	});

	it("omits a huge tool result it cannot digest instead of emptying it", async () => {
		const payload = "x".repeat(200_000);
		const messages: ModelMessage[] = [
			{ role: "user", content: "Read the file." },
			textToolResultMessage("call-1", payload),
		];
		const maxOutputTokens = 1_024;
		const maxModelContext = 16_384;
		expect(requiredTokens(messages, maxOutputTokens)).toBeGreaterThan(
			maxModelContext,
		);

		const after = shrunkMessages(
			await runGuard(guardFor({ maxModelContext, maxOutputTokens }), messages),
		);

		expect(after[1]).toEqual(
			replacedToolResult(messages[1], OMITTED_RESULT_TEXT),
		);
		expect(requiredTokens(after, maxOutputTokens)).toBeLessThanOrEqual(
			maxModelContext,
		);
	});

	it("shrinks both huge tool results when one is not enough", async () => {
		const largePayload = hugeListingPayload("large", 4_000);
		const smallPayload = hugeListingPayload("small", 1_200);
		const messages: ModelMessage[] = [
			{ role: "user", content: "List the files." },
			toolResultMessage("call-large", largePayload),
			toolResultMessage("call-small", smallPayload),
		];
		const maxOutputTokens = 512;

		const bothShrunk = [
			messages[0],
			replacedToolResult(messages[1], digestFor(largePayload)),
			replacedToolResult(messages[2], digestFor(smallPayload)),
		];
		const largeOnly = [
			messages[0],
			replacedToolResult(messages[1], digestFor(largePayload)),
			messages[2],
		];
		const bothRequired = requiredTokens(bothShrunk, maxOutputTokens);
		const largeOnlyRequired = requiredTokens(largeOnly, maxOutputTokens);
		expect(bothRequired).toBeLessThan(largeOnlyRequired);

		// Between "both shrunk fits" and "only the largest shrunk fits": the
		// step needs both.
		const maxModelContext = Math.floor((bothRequired + largeOnlyRequired) / 2);
		expect(requiredTokens(messages, maxOutputTokens)).toBeGreaterThan(
			maxModelContext,
		);
		expect(largeOnlyRequired).toBeGreaterThan(maxModelContext);

		const after = shrunkMessages(
			await runGuard(guardFor({ maxModelContext, maxOutputTokens }), messages),
		);

		expect(after).toEqual(bothShrunk);
		expect(requiredTokens(after, maxOutputTokens)).toBeLessThanOrEqual(
			maxModelContext,
		);
	});

	it("shrinks the largest tool result first", async () => {
		const largePayload = hugeListingPayload("large", 4_000);
		const smallPayload = hugeListingPayload("small", 1_200);
		const messages: ModelMessage[] = [
			{ role: "user", content: "List the files." },
			toolResultMessage("call-large", largePayload),
			toolResultMessage("call-small", smallPayload),
		];
		const maxOutputTokens = 512;

		const largeOnly = [
			messages[0],
			replacedToolResult(messages[1], digestFor(largePayload)),
			messages[2],
		];
		const smallOnly = [
			messages[0],
			messages[1],
			replacedToolResult(messages[2], digestFor(smallPayload)),
		];
		const largeOnlyRequired = requiredTokens(largeOnly, maxOutputTokens);
		const smallOnlyRequired = requiredTokens(smallOnly, maxOutputTokens);
		expect(largeOnlyRequired).toBeLessThan(smallOnlyRequired);

		// A window that fits once the LARGEST result is a digest, but would
		// still be over if only the smaller one were: the guard must pick the
		// largest first and stop there.
		const maxModelContext = Math.floor(
			(largeOnlyRequired + smallOnlyRequired) / 2,
		);

		const after = shrunkMessages(
			await runGuard(guardFor({ maxModelContext, maxOutputTokens }), messages),
		);

		expect(after).toEqual(largeOnly);
		expect(requiredTokens(after, maxOutputTokens)).toBeLessThanOrEqual(
			maxModelContext,
		);
	});

	it("truncates the largest text part when no tool result can free enough", async () => {
		const longText = Array.from(
			{ length: 20_000 },
			() => "alpha bravo charlie",
		).join(" ");
		const messages: ModelMessage[] = [
			{ role: "user", content: [{ type: "text", text: longText }] },
		];
		const maxOutputTokens = 512;
		const maxModelContext = 8_192;
		expect(requiredTokens(messages, maxOutputTokens)).toBeGreaterThan(
			maxModelContext,
		);

		const after = shrunkMessages(
			await runGuard(guardFor({ maxModelContext, maxOutputTokens }), messages),
		);

		// Still a valid ModelMessage[]: the user message and its text part.
		expect(after[0].role).toBe("user");
		const parts = after[0].content as Array<{ type: string; text?: string }>;
		expect(Array.isArray(parts)).toBe(true);
		const textPart = parts[0];
		expect(textPart.type).toBe("text");
		expect((textPart.text ?? "").length).toBeLessThan(longText.length);
		expect(requiredTokens(after, maxOutputTokens)).toBeLessThanOrEqual(
			maxModelContext,
		);
		// The caller's messages are never mutated.
		expect(messages[0]).toEqual({
			role: "user",
			content: [{ type: "text", text: longText }],
		});
	});

	it("frees older text before the person's newest message", async () => {
		// The newest message is the LARGEST text in the step, so a guard that
		// only sorts by size would cut the person's own words first. Older text
		// can free the little this step is over by, and must be cut instead.
		const olderText = Array.from(
			{ length: 4_000 },
			() => "older words here",
		).join(" ");
		const newestText = Array.from(
			{ length: 20_000 },
			() => "alpha bravo charlie",
		).join(" ");
		const messages: ModelMessage[] = [
			{ role: "user", content: olderText },
			{ role: "user", content: newestText },
		];
		const maxOutputTokens = 512;
		const maxModelContext = requiredTokens(messages, maxOutputTokens) - 100;
		expect(requiredTokens(messages, maxOutputTokens)).toBeGreaterThan(
			maxModelContext,
		);
		// What a guard sorting only by size would cut first.
		expect(estimateTokenCount(newestText)).toBeGreaterThan(
			estimateTokenCount(olderText),
		);

		const after = shrunkMessages(
			await runGuard(guardFor({ maxModelContext, maxOutputTokens }), messages),
		);

		expect(after[1]).toEqual(messages[1]);
		const olderAfter = after[0]?.content as string;
		expect(olderAfter.length).toBeLessThan(olderText.length);
		expect(requiredTokens(after, maxOutputTokens)).toBeLessThanOrEqual(
			maxModelContext,
		);
	});

	it("is deterministic for the same input", async () => {
		const payload = hugeListingPayload("large", 2_000);
		const messages: ModelMessage[] = [
			{ role: "user", content: "List everything in /Documents." },
			toolResultMessage("call-1", payload),
		];
		const maxOutputTokens = 1_024;
		const maxModelContext = 16_384;
		const snapshot = structuredClone(messages);
		const guard = guardFor({ maxModelContext, maxOutputTokens });

		const first = await runGuard(guard, messages, 1);
		const second = await runGuard(guard, messages, 1);

		expect(second).toEqual(first);
		expect(messages).toEqual(snapshot);
	});

	it("logs one content-free line per shrink", async () => {
		const payload = hugeListingPayload("large", 2_000);
		const messages: ModelMessage[] = [
			{ role: "user", content: "List everything in /Documents." },
			toolResultMessage("call-1", payload),
		];
		const maxOutputTokens = 1_024;
		const maxModelContext = 16_384;
		const promptBefore = promptTokens(messages);

		const after = shrunkMessages(
			await runGuard(
				guardFor({ maxModelContext, maxOutputTokens }),
				messages,
				7,
			),
		);

		expect(after).toHaveLength(2);
		expect(warnSpy).toHaveBeenCalledTimes(1);
		const line = String(warnSpy.mock.calls[0]?.[0]);
		expect(line).toMatch(
			/^\[NORMAL_CHAT_MODEL\] context guard step=7 prompt=\d+ required=\d+ budget=16384 shrunk=1 after=\d+$/,
		);
		expect(line).toContain(`prompt=${promptBefore}`);
		expect(line).toContain(
			`required=${promptBefore + maxOutputTokens + CONTEXT_GUARD_MARGIN_TOKENS}`,
		);
		// Content-free: no payload text, result names, or message text.
		expect(line).not.toContain("contains 2000 items");
		expect(line).not.toContain("large-0.txt");
		expect(line).not.toContain("Documents");
	});
});

// ---------------------------------------------------------------------------
// The complete output, pinned. A case names every part the guard changed and
// what it left there; the whole returned list must then be the input with
// exactly those changes, byte for byte, so order, ids, provider options and
// every other field are pinned with them.

const CUT = TRUNCATED_SUFFIX;
const OMIT = OMITTED_RESULT_TEXT;

/** A text made of `count` words, so its token count is easy to reason about. */
function words(count: number, word = "lorem"): string {
	return Array.from({ length: count }, () => word).join(" ");
}

function call(id: string, extra: Record<string, unknown> = {}) {
	return {
		type: "tool-call" as const,
		toolCallId: id,
		toolName: "files",
		input: { id },
		...extra,
	};
}

function result(
	id: string,
	output: ToolResultOutput,
	extra: Record<string, unknown> = {},
) {
	return {
		type: "tool-result" as const,
		toolCallId: id,
		toolName: "files",
		output,
		...extra,
	};
}

const json = (value: JSONValue): ToolResultOutput => ({ type: "json", value });
const text = (value: string): ToolResultOutput => ({ type: "text", value });
const calls = (...ids: string[]): ModelMessage => ({
	role: "assistant",
	content: ids.map((id) => call(id)),
});
const tool = (...parts: ReturnType<typeof result>[]): ModelMessage => ({
	role: "tool",
	content: parts,
});
const user = (content: string): ModelMessage => ({ role: "user", content });

/** A kept prefix of the original text plus "…", or the whole new text. */
type Edit = [at: string, to: string | { keep: number }];

type EditableMessage = {
	content:
		| string
		| Array<{ type: string; text?: string; output?: ToolResultOutput }>;
};

function cut(original: string, to: string | { keep: number }): string {
	return typeof to === "string" ? to : `${original.slice(0, to.keep)}…`;
}

function applyEdits(messages: ModelMessage[], edits: Edit[]): ModelMessage[] {
	const next = structuredClone(messages);
	for (const [at, to] of edits) {
		const [messageIndex, partIndex] = at.split(".").map(Number);
		const message = next[messageIndex as number] as EditableMessage;
		if (typeof message.content === "string") {
			message.content = cut(message.content, to);
			continue;
		}
		const part = message.content[partIndex as number];
		if (!part) throw new Error(`no part at ${at}`);
		if (part.type === "tool-result") {
			part.output = { type: "text", value: to as string };
		} else {
			part.text = cut(part.text ?? "", to);
		}
	}
	return next;
}

type PinnedCase = {
	name: string;
	messages: ModelMessage[];
	/** How far the input is over the window: 0 just fits, 1 just does not. */
	over?: number;
	window?: number;
	edits: Edit[] | null;
	shrunk?: number;
};

const bigListing = hugeListingPayload("big", 40);
const bigDigest = `${deriveToolResultDigest(bigListing)}${CUT}`;

const PINNED_CASES: PinnedCase[] = [
	{
		name: "a step that fits exactly is left alone",
		messages: [user("go"), calls("a"), tool(result("a", json(bigListing)))],
		over: 0,
		edits: null,
	},
	{
		name: "one token over digests a json result",
		messages: [user("go"), calls("a"), tool(result("a", json(bigListing)))],
		edits: [["2.0", bigDigest]],
	},
	{
		name: "text, error and denied outputs are omitted, largest first",
		messages: [
			user("go"),
			calls("a", "b", "c", "d"),
			tool(
				result("a", text(words(100))),
				result("b", { type: "error-text", value: words(300) }),
				result("c", { type: "error-json", value: { message: words(200) } }),
				result("d", { type: "execution-denied", reason: words(400) }),
			),
		],
		window: 0,
		edits: [
			["2.0", OMIT],
			["2.1", OMIT],
			["2.2", OMIT],
			["2.3", OMIT],
		],
	},
	{
		name: "parallel results: only the largest is cut when that is enough",
		messages: [
			user("go"),
			calls("a", "b", "c"),
			tool(
				result("a", text(words(100))),
				result("b", text(words(300))),
				result("c", text(words(200))),
			),
		],
		edits: [["2.1", OMIT]],
	},
	{
		name: "equal results are cut in message and part order",
		messages: [
			user("go"),
			calls("a", "b"),
			tool(result("a", text(words(100))), result("b", text(words(100)))),
			calls("c"),
			tool(result("c", text(words(100)))),
		],
		over: 250,
		edits: [
			["2.0", OMIT],
			["2.1", OMIT],
		],
	},
	{
		name: "several steps: an older, larger result goes before the latest",
		messages: [
			user("go"),
			calls("a"),
			tool(result("a", text(words(300)))),
			{ role: "assistant", content: "Looking further." },
			calls("b"),
			tool(result("b", text(words(200)))),
		],
		edits: [["2.0", OMIT]],
	},
	{
		name: "the latest result is not protected when it is the largest",
		messages: [
			user("go"),
			calls("a"),
			tool(result("a", text(words(100)))),
			calls("b"),
			tool(result("b", text(words(400)))),
		],
		edits: [["4.0", OMIT]],
	},
	{
		name: "a result without a matching call is cut like any other",
		messages: [user("go"), tool(result("orphan", text(words(300))))],
		edits: [["1.0", OMIT]],
	},
	{
		name: "a provider-executed result inside an assistant message",
		messages: [
			user("go"),
			{
				role: "assistant",
				content: [
					{ type: "text", text: "Searching." },
					call("a", { providerExecuted: true }),
					result("a", json(bigListing), {
						providerOptions: { test: { keep: true } },
					}),
				],
			},
		],
		edits: [["1.2", bigDigest]],
	},
	{
		name: "provider options and unknown fields stay on messages and parts",
		messages: [
			{
				role: "system",
				content: "Be brief.",
				providerOptions: { t: { s: 1 } },
			},
			user("go"),
			calls("a"),
			{
				role: "tool",
				providerOptions: { t: { m: 1 } },
				content: [
					result(
						"a",
						{
							type: "text",
							value: words(300),
							providerOptions: { t: { dropped: true } },
						},
						{ providerOptions: { t: { p: 1 } }, extra: "kept" },
					),
				],
			},
		],
		edits: [["3.0", OMIT]],
	},
	{
		name: "a content result is digested from its text, pictures and all",
		messages: [
			user("go"),
			calls("a"),
			tool(
				result("a", {
					type: "content",
					value: [
						{ type: "text", text: words(400) },
						{
							type: "image-data",
							data: "A".repeat(400),
							mediaType: "image/png",
						},
						{ type: "text", text: "tail" },
					],
				}),
			),
		],
		edits: [["2.0", `${words(400).slice(0, 1499)}…${CUT}`]],
	},
	{
		name: "a content result with no text is omitted",
		messages: [
			user("go"),
			calls("a"),
			tool(
				result("a", {
					type: "content",
					value: [
						{
							type: "image-data",
							data: "A".repeat(900),
							mediaType: "image/png",
						},
					],
				}),
			),
		],
		edits: [["2.0", OMIT]],
	},
	{
		name: "a picture in a message is never touched",
		messages: [
			{
				role: "user",
				content: [
					{ type: "text", text: words(300) },
					{ type: "image", image: "A".repeat(4000), mediaType: "image/png" },
					{
						type: "file",
						data: "B".repeat(4000),
						mediaType: "application/pdf",
					},
				],
			},
		],
		window: 0,
		edits: [["0.0", { keep: 0 }]],
	},
	{
		name: "a result no larger than its notice is left for the text cut",
		messages: [
			user("go"),
			calls("a"),
			// {"type":"text","value":...} of both is the same size.
			tool(result("a", text(OMIT))),
			{ role: "assistant", content: words(50) },
		],
		edits: [["3", { keep: 294 }]],
		shrunk: 2,
	},
	{
		name: "a result one token larger than its notice is replaced",
		messages: [user("go"), calls("a"), tool(result("a", text(`${OMIT}.`)))],
		edits: [["2.0", OMIT]],
	},
	{
		name: "results too small to free enough, then the model's text is cut",
		messages: [
			user(words(100, "older")),
			{ role: "assistant", content: [{ type: "text", text: words(200) }] },
			user(words(300, "newest")),
			calls("a"),
			tool(result("a", text("ok"))),
		],
		over: 50,
		edits: [["1.0", { keep: 1047 }]],
		shrunk: 2,
	},
	{
		name: "text order: model, then older user, then newest user",
		messages: [
			user(words(100, "older")),
			{ role: "assistant", content: words(40) },
			{ role: "user", content: [{ type: "text", text: words(300, "newest") }] },
			{
				role: "user",
				content: [
					{ type: "image", image: "AAAA", mediaType: "image/png" },
					{ type: "text", text: "  " },
				],
			},
		],
		over: 250,
		edits: [
			["0", { keep: 84 }],
			["1", { keep: 0 }],
		],
		shrunk: 3,
	},
	{
		name: "an impossible window cuts everything it can",
		messages: [
			{ role: "system", content: words(30) },
			user(words(100, "older")),
			{
				role: "assistant",
				content: [{ type: "text", text: words(40) }, call("a")],
			},
			tool(result("a", json(bigListing))),
			user(words(20, "newest")),
		],
		window: 0,
		edits: [
			["0", { keep: 0 }],
			["1", { keep: 0 }],
			["2.0", { keep: 0 }],
			["3.0", bigDigest],
			["4", { keep: 0 }],
		],
	},
	{
		name: "nothing to cut leaves the step alone",
		messages: [user(""), calls("a"), tool(result("a", text("ok")))],
		window: 0,
		edits: null,
	},
];

describe("the guard's complete output", () => {
	it.each(PINNED_CASES)("$name", async (pinned) => {
		const { messages } = pinned;
		const maxOutputTokens = 100;
		const maxModelContext =
			pinned.window ??
			requiredTokens(messages, maxOutputTokens) - (pinned.over ?? 1);
		const snapshot = JSON.stringify(messages);

		const out = await runGuard(
			guardFor({ maxModelContext, maxOutputTokens }),
			messages,
		);

		expect(JSON.stringify(messages)).toBe(snapshot);
		if (pinned.edits === null) {
			expect(out).toBeUndefined();
			expect(warnSpy).not.toHaveBeenCalled();
			return;
		}
		const expected = applyEdits(messages, pinned.edits);
		expect(out).toStrictEqual({ messages: expected });
		expect(JSON.stringify(out?.messages)).toBe(JSON.stringify(expected));
		expect(String(warnSpy.mock.calls[0]?.[0])).toContain(
			`shrunk=${pinned.shrunk ?? pinned.edits.length} after=${promptTokens(expected)}`,
		);
	});
});

// Many generated conversations, each run against a ladder of windows. One hash
// per conversation covers every output and every log line of its ladder.

function seeded(seed: number): (below: number) => number {
	let state = seed;
	return (below) => {
		state = (state * 48_271) % 2_147_483_647;
		return state % below;
	};
}

function generatedConversation(seed: number): ModelMessage[] {
	const pick = seeded(seed);
	const length = () => [1, 8, 20, 60, 250, 700][pick(6)] as number;
	const picture = {
		type: "image-data" as const,
		data: "A".repeat(200),
		mediaType: "image/png",
	};
	const output = (): ToolResultOutput => {
		switch (pick(7)) {
			case 0:
				return text(words(length()));
			case 1:
				return json(hugeListingPayload(`set${pick(9)}`, length() % 90));
			case 2:
				return json({ success: false, note: words(length()) });
			case 3:
				return {
					type: "content",
					value: [{ type: "text", text: words(length()) }, picture],
				};
			case 4:
				return { type: "error-text", value: words(length()) };
			case 5:
				return { type: "error-json", value: { message: words(length()) } };
			default:
				return { type: "content", value: [picture] };
		}
	};
	const messages: ModelMessage[] = [];
	if (pick(2)) messages.push({ role: "system", content: words(length()) });
	const turns = 1 + pick(3);
	for (let turn = 0; turn < turns; turn += 1) {
		messages.push(
			pick(3) === 0
				? {
						role: "user",
						content: [
							{ type: "text", text: words(length(), "ask") },
							{ type: "image", image: "AAAA", mediaType: "image/png" },
						],
					}
				: user(words(length(), "ask")),
		);
		const steps = pick(4);
		for (let step = 0; step < steps; step += 1) {
			const ids = Array.from(
				{ length: 1 + pick(3) },
				(_, index) => `${turn}-${step}-${index}`,
			);
			if (pick(5) === 0) {
				messages.push({
					role: "assistant",
					content: ids.flatMap((id) => [
						call(id, { providerExecuted: true }),
						result(id, output()),
					]),
				});
				continue;
			}
			// Now and then the call is missing and only its result is there.
			if (pick(6) !== 0) {
				messages.push({
					role: "assistant",
					content: [
						{ type: "text", text: words(length(), "said") },
						...ids.map((id) => call(id)),
					],
				});
			}
			messages.push(tool(...ids.map((id) => result(id, output()))));
		}
		if (pick(2)) {
			messages.push({ role: "assistant", content: words(length(), "answer") });
		}
	}
	return messages;
}

async function ladderHash(messages: ModelMessage[]): Promise<string> {
	const maxOutputTokens = 100;
	const required = requiredTokens(messages, maxOutputTokens);
	const floor = maxOutputTokens + CONTEXT_GUARD_MARGIN_TOKENS;
	const hash = createHash("sha256");
	const snapshot = JSON.stringify(messages);
	for (const share of [1, 0.9, 0.75, 0.5, 0.3, 0.15, 0.05, 0]) {
		warnSpy.mockClear();
		const maxModelContext =
			share === 1
				? required - 1
				: floor + Math.floor((required - floor) * share);
		const out = await runGuard(
			guardFor({ maxModelContext, maxOutputTokens }),
			messages,
		);
		hash.update(JSON.stringify([out ?? null, warnSpy.mock.calls]));
	}
	expect(JSON.stringify(messages)).toBe(snapshot);
	return hash.digest("hex").slice(0, 16);
}

const GENERATED_HASHES: string[] = [
	"0baa86758e70c6f2",
	"bada0b8635c810c4",
	"44b5865e9c2ca3d6",
	"44161562b0840c70",
	"db42961b6b821d1d",
	"3943c501da08927d",
	"016e385e67fbfc7b",
	"161551ff976cff9e",
	"92cb6b1434ec86b1",
	"5d5cc6113df3d893",
	"89c03f6dce83919a",
	"8c83db63452f3dfe",
	"b66fb603f6c93782",
	"f66c60433f15fe74",
	"5d2aa698179e5aaf",
	"7e5754b71c083cc6",
	"052e0b0ccec923b7",
	"8d85dcfa325aa1b5",
	"c59c9fa3b7bc891e",
	"810615f261c0d927",
	"26e390d1b6cbfa35",
	"213ee2afb2587144",
	"9e1da2ddb4c52b71",
	"53190cd677cb7da0",
	"e4a1d3f21f56b96d",
	"7339e1844fa7ddbb",
	"603712ed67a81876",
	"a62e1757ac2befd7",
	"8f11305b3682ed29",
	"dbf2da08fef8c898",
	"0cf45be0c4eda5d1",
	"6dc591620f683cd5",
	"dc35903569e6c67b",
	"ec3f08e1d0bcf1dd",
	"22887aca60a937dd",
	"2735ec695a2d3ed8",
	"24de5cb325f1d3ae",
	"9f6c00af44ca0c93",
	"ef18224f75843398",
	"592ab923f0ef65c8",
	"6ad1b365321a01f8",
	"c423046167d1c203",
	"17526475a63851ab",
	"d936ad09fc730c20",
	"dac1a080ff3897f4",
	"71522a428a0eab63",
	"c8cff3551921f58f",
	"881e71f35f550cba",
	"cff4c7a67652fabf",
	"49f919884bf76061",
	"e97dbae27e943b9f",
	"cf3191432760cfdc",
	"96569d5eff03db35",
	"9a29e98ae916b7f1",
	"cb68f937ea012875",
	"e7a96582d43408ca",
	"f58dad034b14e100",
	"3e894580cc8c81a8",
	"142b74eedd247efc",
	"2cc778206023a280",
	"3e697975a3cfb80a",
	"1149751cf77783ba",
	"ce97624f2e65e5fb",
	"136671da8237d682",
	"45ccb1b2111075c4",
	"982413c6deb4ace8",
	"8b5d89fef6d90876",
	"c304d0c0a2fcdca1",
	"e9ed40f4cad4fa7e",
	"efed80322d46b64b",
	"dc3b0b5caa655600",
	"b0d22aa964710265",
	"e8fb6040d82a5f79",
	"be915f33bb196f53",
	"e38ce5621ff1bc83",
	"3dc4b24116cd0a91",
	"23f83aed9e95f6a3",
	"c76c4e5bc49728fd",
	"dfdbf62e4d186290",
	"1e2e14cdc6adfdee",
	"ac6660303c2c0c23",
	"82af33a8b903aaea",
	"05d21b2495e5cdcb",
	"ec3f19cabd4f232f",
	"2419592e4d9f6a9e",
	"bcc1d17c5518512c",
	"946896c0f9bc923b",
	"b783cef42e012da6",
	"15d1c5c90e8e3b27",
	"feb0dcd661325581",
	"f8fc3c31ec231f4b",
	"12ebd3d8ee0abc7c",
	"597e929aef8a4fc0",
	"d6b3f870f3edfdd4",
	"a6f35a4da0743f31",
	"ae4eb4b3740d0330",
	"7327d752a669df0c",
	"3b25ec887bf72a61",
	"41499995490bf60a",
	"b26651d49c6c550b",
	"7e260ac6596056c2",
	"6eca18e8fd318d2c",
	"e5feb8f85f28d9a8",
	"86a256ec5ff3c0fa",
	"a49da67982782bdc",
	"636e97a7b18c751c",
	"c9dca71f165433d9",
	"73109e67b5ff7fce",
	"00f821d8c4e5b822",
	"db3716505a1ae055",
	"2e9f6ae0e700e7e8",
	"53a7c462dbc4158c",
	"690d80af886c9ab7",
	"3e3281a816ef4644",
	"0396eaa101f1a287",
	"3416eae2337f68f0",
	"873ce715b6b23b58",
	"e43c302a7ece901c",
	"57f3a1fda29edefa",
	"ebbb5935b638dcbd",
];

describe("the guard over generated conversations", () => {
	it("returns what it has always returned", async () => {
		const hashes: string[] = [];
		for (let seed = 1; seed <= 120; seed += 1) {
			hashes.push(await ladderHash(generatedConversation(seed * 7_919)));
		}
		expect(hashes).toEqual(GENERATED_HASHES);
	});
});
