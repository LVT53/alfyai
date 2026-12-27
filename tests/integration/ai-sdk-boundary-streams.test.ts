// What a turn does with a provider's odd reply, on AI SDK 6, through the real
// engine and the real SDK. Written before the move to AI SDK 7
// (docs/plans/ai-sdk-7-upgrade/implementation.md), where a trial upgrade passed
// every unit test while a tool ran twice after a provider error.
//
// Every row is one line (see `line` in the helpers):
//   requests primary+fallback | tool runs primary+fallback | end | answer | tool events
// Every `v6` value is what happens today. A row with a D-number (section 3 of the
// plan) changes on purpose; `v7` says what is expected then. The upgrade edits
// those `v6` values only. Rows without a D-number must stay as they are.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as H from "./ai-sdk-boundary.test-helpers";

// Lazy wrappers: the helpers import the mocked modules themselves.
vi.mock("$lib/server/services/providers", () => ({
	getProviderByName: async () => null,
	getProviderWithSecrets: (id: string) =>
		H.providersMock.getProviderWithSecrets(id),
	decryptApiKey: () => "synthetic",
}));
vi.mock("$lib/server/services/provider-models", () => ({
	listEnabledProviderModels: (id: string) =>
		H.providerModelsMock.listEnabledProviderModels(id),
	getProviderModel: (id: string) => H.providerModelsMock.getProviderModel(id),
}));

type Row = { v6: string; d?: string; v7?: string };

// ----- outcomes shared by many rows ----------------------------------------

/** The engine asks the same provider again, and its second reply is the answer. */
const ASKED_AGAIN = "2+0 | 0+0 | answered/natural_stop | primary second | ";
/** The same after a tool: it ran once, and the reply after it is the answer. */
const TOOL_THEN_ANSWER =
	"2+0 | 1+0 | answered/natural_stop | primary second | call:c1 result:c1";
/** A whole (not streamed) run tells the caller no tool events. */
const PLAIN_TOOL_THEN_ANSWER =
	"2+0 | 1+0 | answered/natural_stop | primary second | ";
const OLDER_TOOL_THEN_ANSWER =
	"2+0 | 1+0 | finish:stop | primary second | call:c1 result:c1";
const OLDER_PLAIN_TOOL_THEN_ANSWER =
	"2+0 | 1+0 | finish:stop | primary second | ";

const V7 = {
	complete: "the reply is complete as it stands: 1+0, answer 'half' (D1)",
	olderStop: "the same, ending finish:stop (D1)",
	lengthTool:
		"the tool does not run (0+0), its row ends as failed, the turn still answers",
	lost: "the fallback is asked (1+1 or more), as for any lost connection",
	lostTool:
		"the tool does not run on the primary (0+…); the fallback is asked, with tools",
};

// ----- 1. finish reasons ----------------------------------------------------

/** The reason as the last chunk (streamed) or the reply (whole) carries it. */
const REASONS = {
	missing: undefined,
	null: null,
	empty: "",
	eos: "eos",
	length: "length",
} as const;
type Reason = keyof typeof REASONS;

const STREAMED: Record<string, { engine: Row; older: Row }> = {
	"missing, text": {
		engine: { v6: ASKED_AGAIN, d: "D1", v7: V7.complete },
		older: {
			v6: "1+0 | 0+0 | finish:other | half | ",
			d: "D1",
			v7: V7.olderStop,
		},
	},
	"missing, tool": {
		engine: { v6: TOOL_THEN_ANSWER },
		older: { v6: OLDER_TOOL_THEN_ANSWER },
	},
	"empty, text": {
		engine: { v6: ASKED_AGAIN, d: "D1", v7: V7.complete },
		older: {
			v6: "1+0 | 0+0 | finish:other | half | ",
			d: "D1",
			v7: V7.olderStop,
		},
	},
	"empty, tool": {
		engine: { v6: TOOL_THEN_ANSWER },
		older: { v6: OLDER_TOOL_THEN_ANSWER },
	},
	"eos, text": {
		engine: { v6: ASKED_AGAIN },
		older: { v6: "1+0 | 0+0 | finish:other | half | " },
	},
	"eos, tool": {
		engine: { v6: TOOL_THEN_ANSWER },
		older: { v6: OLDER_TOOL_THEN_ANSWER },
	},
	"length, text": {
		engine: { v6: ASKED_AGAIN },
		older: { v6: "1+0 | 0+0 | finish:length | half | " },
	},
	"length, tool": {
		engine: { v6: TOOL_THEN_ANSWER, d: "D4", v7: V7.lengthTool },
		older: { v6: OLDER_TOOL_THEN_ANSWER, d: "D4", v7: V7.lengthTool },
	},
};

const WHOLE_TEXT = {
	engine: { v6: ASKED_AGAIN },
	older: { v6: "1+0 | 0+0 | finish:other | whole | " },
};
const WHOLE_TOOL = {
	engine: { v6: PLAIN_TOOL_THEN_ANSWER },
	older: { v6: OLDER_PLAIN_TOOL_THEN_ANSWER },
};
const WHOLE: Record<
	`${Reason}, ${"text" | "tool"}`,
	{ engine: Row; older: Row }
> = {
	"missing, text": WHOLE_TEXT,
	"missing, tool": WHOLE_TOOL,
	"null, text": WHOLE_TEXT,
	"null, tool": WHOLE_TOOL,
	"empty, text": WHOLE_TEXT,
	"empty, tool": WHOLE_TOOL,
	"eos, text": WHOLE_TEXT,
	"eos, tool": WHOLE_TOOL,
	"length, text": {
		engine: { v6: ASKED_AGAIN },
		older: { v6: "1+0 | 0+0 | finish:length | whole | " },
	},
	"length, tool": {
		engine: { v6: PLAIN_TOOL_THEN_ANSWER, d: "D4", v7: V7.lengthTool },
		older: { v6: OLDER_PLAIN_TOOL_THEN_ANSWER, d: "D4", v7: V7.lengthTool },
	},
};

// ----- 2. replies that close too early --------------------------------------

const cutBody = () =>
	H.jsonResponse(H.wholeReply({ text: "half" }, "stop").slice(0, 60));

const CLOSED_EARLY: Array<{
	name: string;
	transport: H.Transport;
	primary: H.Responder;
	engine: Row;
	older: Row;
}> = [
	{
		name: "text, closed with no [DONE] and no reason",
		transport: "streaming",
		primary: H.wire([H.textChunk("half")]),
		engine: { v6: ASKED_AGAIN, d: "D6", v7: V7.lost },
		older: { v6: "1+0 | 0+0 | finish:other | half | ", d: "D6", v7: V7.lost },
	},
	{
		name: "tool, closed with no [DONE] and no reason",
		transport: "streaming",
		primary: H.wire([H.callChunk()]),
		engine: { v6: TOOL_THEN_ANSWER, d: "D6", v7: V7.lostTool },
		older: { v6: OLDER_TOOL_THEN_ANSWER, d: "D6", v7: V7.lostTool },
	},
	{
		name: "a stream holding only [DONE]",
		transport: "streaming",
		primary: H.wire([H.DONE]),
		engine: { v6: ASKED_AGAIN, d: "D6", v7: V7.lost },
		older: { v6: "1+0 | 0+0 | finish:other |  | ", d: "D6", v7: V7.lost },
	},
	{
		name: "a whole reply cut off midway",
		transport: "plain",
		primary: cutBody,
		engine: { v6: ASKED_AGAIN, d: "D6", v7: V7.lost },
		older: { v6: "1+0 | 0+0 | throws |  | ", d: "D6", v7: V7.lost },
	},
	{
		name: "a whole reply that is an error object",
		transport: "plain",
		primary: () =>
			H.jsonResponse(JSON.stringify({ error: { message: "boom", code: 503 } })),
		engine: { v6: ASKED_AGAIN, d: "D6", v7: V7.lost },
		older: { v6: "1+0 | 0+0 | throws |  | ", d: "D6", v7: V7.lost },
	},
	{
		name: "a whole reply that is not JSON",
		transport: "plain",
		primary: () => H.jsonResponse("{oops"),
		engine: { v6: ASKED_AGAIN, d: "D6", v7: V7.lost },
		older: { v6: "1+0 | 0+0 | throws |  | ", d: "D6", v7: V7.lost },
	},
];

// ----- 3. an error in the middle of a reply ---------------------------------

const ERRORS = {
	"503": H.data({ error: { message: "boom", code: 503 } }),
	overloaded: H.data({
		error: { message: "overloaded", type: "overloaded_error" },
	}),
	"an unreadable chunk": "data: {oops\n\n",
	"valid JSON without choices": H.data({
		object: "error",
		message: "boom",
		code: 500,
	}),
	// The SDK rejects this one; only the guard in completion-tools.ts keeps its
	// late call from running beside the fallback's.
	"choices the SDK rejects": H.chunk({ content: 5 }),
};
const TAILS = {
	nothing: [],
	"[DONE]": [H.DONE],
	"a late tool_calls": [H.chunk({}, "tool_calls"), H.DONE],
	"a late eos": [H.chunk({}, "eos"), H.DONE],
};
/** Every error with every tail ends the same way today. */
const AFTER_ERROR = {
	tool: {
		// All at once, the call is announced and its row is never closed.
		engineAtOnce: {
			v6: "2+0 | 1+0 | answered/natural_stop | primary second | call:c1",
			d: "D2, D6",
			v7: V7.lostTool,
		},
		engineSpaced: { v6: TOOL_THEN_ANSWER, d: "D2, D6", v7: V7.lostTool },
		older: {
			v6: "1+0 | 1+0 | error |  | call:c1",
			d: "D2, D6",
			v7: "the tool does not run (0+0); the fallback may be asked",
		},
		olderSpaced: {
			v6: "1+0 | 1+0 | error |  | call:c1 result:c1",
			d: "D2, D6",
			v7: "the tool does not run (0+0); the fallback may be asked",
		},
	},
	text: {
		engine: { v6: ASKED_AGAIN, d: "D6", v7: V7.lost },
		older: {
			v6: "1+0 | 0+0 | error | half | ",
		},
	},
};

// ---------------------------------------------------------------------------

beforeEach(() => {
	vi.spyOn(console, "warn").mockImplementation(() => {});
	vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const PATHS = { engine: H.engine, older: H.older };

async function check(
	path: keyof typeof PATHS,
	transport: H.Transport,
	primary: H.Responder,
	row: Row,
) {
	const seen = await PATHS[path](transport, { primary: [primary] }).observe();
	// The one thing no version may do: run the tool for both providers, or twice.
	expect(seen.ran[0] + seen.ran[1]).toBeLessThanOrEqual(1);
	expect(H.line(seen), row.d ?? "must not change").toBe(row.v6);
}

describe.each(["engine", "older"] as const)("%s path", (path) => {
	it.each(Object.entries(STREAMED))("streamed, %s", async (name, rows) => {
		const [reason, kind] = name.split(", ") as [Reason, "text" | "tool"];
		const finish = REASONS[reason];
		await check(
			path,
			"streaming",
			H.wire([
				kind === "tool" ? H.callChunk() : H.textChunk("half"),
				...(finish === undefined ? [] : [H.chunk({}, finish)]),
				H.DONE,
			]),
			rows[path],
		);
	});

	it.each(Object.entries(WHOLE))("whole, %s", async (name, rows) => {
		const [reason, kind] = name.split(", ") as [Reason, "text" | "tool"];
		const body = H.wholeReply(
			kind === "tool"
				? { call: { id: "c1", name: "lookup" } }
				: { text: "whole" },
			REASONS[reason],
		);
		await check(path, "plain", () => H.jsonResponse(body), rows[path]);
	});

	it.each(CLOSED_EARLY)("$name", async (c) => {
		await check(path, c.transport, c.primary, c[path]);
	});
});

const errorCases = Object.keys(ERRORS).flatMap((error) =>
	Object.keys(TAILS).flatMap((tail) =>
		[0, 15].map((gap) => ({
			error: error as keyof typeof ERRORS,
			tail: tail as keyof typeof TAILS,
			gap,
		})),
	),
);

describe.each(["engine", "older"] as const)("%s path, an error", (path) => {
	it.each(errorCases)(
		"a call, then $error, then $tail, $gap ms apart",
		async (c) => {
			const rows = AFTER_ERROR.tool;
			const row =
				path === "engine"
					? c.gap
						? rows.engineSpaced
						: rows.engineAtOnce
					: c.gap
						? rows.olderSpaced
						: rows.older;
			await check(
				path,
				"streaming",
				H.wire([H.callChunk(), ERRORS[c.error], ...TAILS[c.tail]], c.gap),
				row,
			);
		},
	);

	it.each(errorCases)(
		"text, then $error, then $tail, $gap ms apart",
		async (c) => {
			await check(
				path,
				"streaming",
				H.wire([H.textChunk("half"), ERRORS[c.error], ...TAILS[c.tail]], c.gap),
				AFTER_ERROR.text[path],
			);
		},
	);
});
