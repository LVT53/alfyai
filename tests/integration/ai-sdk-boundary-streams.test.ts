// What a turn does with a provider's odd reply, through the real engine and the
// real SDK. Written before the move to AI SDK 7
// (docs/plans/ai-sdk-7-upgrade/implementation.md), where a trial upgrade passed
// every unit test while a tool ran twice after a provider error.
//
// Every row is one line (see `line` in the helpers):
//   requests primary+fallback | tool runs primary+fallback | end | answer | tool events
// `now` is what happens. A row with a D-number (section 3 of the plan) changed on
// purpose with AI SDK 7: `v6` is what AI SDK 6 did and `why` says what changed.
// Every other row is as it was on AI SDK 6.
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

type Row = { now: string; d?: string; v6?: string; why?: string };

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
/** The fallback is asked, is given the tools, and answers. */
const FALLBACK_ANSWERS =
	"1+2 | 0+1 | answered/natural_stop | fallback answer | call:fb-1 result:fb-1";
const OLDER_FALLBACK_ANSWERS =
	"1+2 | 1+0 | finish:stop | fallback answer | call:fb-1 result:fb-1";

const WHY = {
	complete: "the reply is complete as it stands",
	lengthTool: "the tool does not run; the turn still answers",
	lost: "the fallback is asked, as for any lost connection",
	lostTool:
		"the tool does not run on the primary; the fallback is asked, with tools",
	notStarted: "the tool never starts, because the reply was never complete",
};

// ----- 1. finish reasons ----------------------------------------------------

/**
 * Reasons a provider documents for a reply it cut off: DeepSeek's first two,
 * vLLM's others. A call in such a reply may be half written.
 */
const CUT_OFF = [
	"insufficient_system_resource",
	"aborted",
	"abort",
	"error",
	"repetition",
] as const;
type CutOff = (typeof CUT_OFF)[number];

/** The reason as the last chunk (streamed) or the reply (whole) carries it. */
const REASONS = {
	missing: undefined,
	null: null,
	empty: "",
	eos: "eos",
	length: "length",
	...(Object.fromEntries(CUT_OFF.map((reason) => [reason, reason])) as {
		[K in CutOff]: K;
	}),
} as const;
type Reason = keyof typeof REASONS;

/** Streamed: the rows of a text reply are as before, a call ends as after `length`. */
const STREAMED_CUT_OFF = CUT_OFF.flatMap((reason) => [
	[
		`${reason}, text`,
		{
			engine: { now: ASKED_AGAIN },
			older: { now: "1+0 | 0+0 | finish:other | half | " },
		},
	],
	[
		`${reason}, tool`,
		{
			engine: {
				now: "2+0 | 0+0 | answered/natural_stop | primary second | call:c1 error:c1",
				d: "D12",
				v6: TOOL_THEN_ANSWER,
				why: WHY.lengthTool,
			},
			older: {
				now: "1+0 | 0+0 | finish:other |  | call:c1",
				d: "D12",
				v6: OLDER_TOOL_THEN_ANSWER,
				why: WHY.lengthTool,
			},
		},
	],
]);

const STREAMED: Record<string, { engine: Row; older: Row }> = {
	...Object.fromEntries(STREAMED_CUT_OFF),
	"missing, text": {
		engine: {
			now: "1+0 | 0+0 | answered/natural_stop | half | ",
			d: "D1",
			v6: ASKED_AGAIN,
			why: WHY.complete,
		},
		older: {
			now: "1+0 | 0+0 | finish:stop | half | ",
			d: "D1",
			v6: "1+0 | 0+0 | finish:other | half | ",
			why: WHY.complete,
		},
	},
	"missing, tool": {
		engine: { now: TOOL_THEN_ANSWER },
		older: { now: OLDER_TOOL_THEN_ANSWER },
	},
	"empty, text": {
		engine: {
			now: "1+0 | 0+0 | answered/natural_stop | half | ",
			d: "D1",
			v6: ASKED_AGAIN,
			why: WHY.complete,
		},
		older: {
			now: "1+0 | 0+0 | finish:stop | half | ",
			d: "D1",
			v6: "1+0 | 0+0 | finish:other | half | ",
			why: WHY.complete,
		},
	},
	"empty, tool": {
		engine: { now: TOOL_THEN_ANSWER },
		older: { now: OLDER_TOOL_THEN_ANSWER },
	},
	"eos, text": {
		engine: { now: ASKED_AGAIN },
		older: { now: "1+0 | 0+0 | finish:other | half | " },
	},
	"eos, tool": {
		engine: { now: TOOL_THEN_ANSWER },
		older: { now: OLDER_TOOL_THEN_ANSWER },
	},
	"length, text": {
		engine: { now: ASKED_AGAIN },
		older: { now: "1+0 | 0+0 | finish:length | half | " },
	},
	"length, tool": {
		engine: {
			now: "2+0 | 0+0 | answered/natural_stop | primary second | call:c1 error:c1",
			d: "D4",
			v6: TOOL_THEN_ANSWER,
			why: WHY.lengthTool,
		},
		older: {
			now: "1+0 | 0+0 | finish:length |  | call:c1",
			d: "D4",
			v6: OLDER_TOOL_THEN_ANSWER,
			why: WHY.lengthTool,
		},
	},
};

const WHOLE_TEXT = {
	engine: { now: ASKED_AGAIN },
	older: { now: "1+0 | 0+0 | finish:other | whole | " },
};
const WHOLE_TOOL = {
	engine: { now: PLAIN_TOOL_THEN_ANSWER },
	older: { now: OLDER_PLAIN_TOOL_THEN_ANSWER },
};
const WHOLE_CUT_OFF = Object.fromEntries(
	CUT_OFF.flatMap((reason) => [
		[`${reason}, text`, WHOLE_TEXT],
		[
			`${reason}, tool`,
			{
				engine: {
					now: ASKED_AGAIN,
					d: "D12",
					v6: PLAIN_TOOL_THEN_ANSWER,
					why: WHY.lengthTool,
				},
				older: {
					now: "1+0 | 0+0 | finish:other |  | ",
					d: "D12",
					v6: OLDER_PLAIN_TOOL_THEN_ANSWER,
					why: WHY.lengthTool,
				},
			},
		],
	]),
) as Record<`${CutOff}, ${"text" | "tool"}`, { engine: Row; older: Row }>;
const WHOLE: Record<
	`${Reason}, ${"text" | "tool"}`,
	{ engine: Row; older: Row }
> = {
	...WHOLE_CUT_OFF,
	"missing, text": WHOLE_TEXT,
	"missing, tool": WHOLE_TOOL,
	"null, text": WHOLE_TEXT,
	"null, tool": WHOLE_TOOL,
	"empty, text": WHOLE_TEXT,
	"empty, tool": WHOLE_TOOL,
	"eos, text": WHOLE_TEXT,
	"eos, tool": WHOLE_TOOL,
	"length, text": {
		engine: { now: ASKED_AGAIN },
		older: { now: "1+0 | 0+0 | finish:length | whole | " },
	},
	"length, tool": {
		engine: {
			now: ASKED_AGAIN,
			d: "D4",
			v6: PLAIN_TOOL_THEN_ANSWER,
			why: WHY.lengthTool,
		},
		older: {
			now: "1+0 | 0+0 | finish:length |  | ",
			d: "D4",
			v6: OLDER_PLAIN_TOOL_THEN_ANSWER,
			why: WHY.lengthTool,
		},
	},
};

// ----- 2. replies that close too early --------------------------------------

// A whole reply that arrives and cannot be read (cut off, not JSON, an error
// object) is no lost connection: the SDK names its own parse error as the cause,
// so it is treated as it was on AI SDK 6.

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
		engine: {
			now: FALLBACK_ANSWERS,
			d: "D6",
			v6: ASKED_AGAIN,
			why: WHY.lost,
		},
		older: {
			now: "1+0 | 0+0 | error | half | ",
			d: "D6",
			v6: "1+0 | 0+0 | finish:other | half | ",
			why: WHY.lost,
		},
	},
	{
		name: "tool, closed with no [DONE] and no reason",
		transport: "streaming",
		primary: H.wire([H.callChunk()]),
		engine: {
			now: "1+2 | 0+1 | answered/natural_stop | fallback answer | call:c1 error:c1 call:fb-1 result:fb-1",
			d: "D6",
			v6: TOOL_THEN_ANSWER,
			why: WHY.lostTool,
		},
		older: {
			now: "1+0 | 0+0 | error |  | call:c1",
			d: "D6",
			v6: OLDER_TOOL_THEN_ANSWER,
			why: WHY.lostTool,
		},
	},
	{
		name: "a stream holding only [DONE]",
		transport: "streaming",
		primary: H.wire([H.DONE]),
		engine: {
			now: FALLBACK_ANSWERS,
			d: "D6",
			v6: ASKED_AGAIN,
			why: WHY.lost,
		},
		older: {
			now: OLDER_FALLBACK_ANSWERS,
			d: "D6",
			v6: "1+0 | 0+0 | finish:other |  | ",
			why: WHY.lost,
		},
	},
	{
		name: "a whole reply cut off midway",
		transport: "plain",
		primary: cutBody,
		engine: { now: ASKED_AGAIN },
		older: { now: "1+0 | 0+0 | throws |  | " },
	},
	{
		name: "a whole reply that is an error object",
		transport: "plain",
		primary: () =>
			H.jsonResponse(JSON.stringify({ error: { message: "boom", code: 503 } })),
		engine: { now: ASKED_AGAIN },
		older: { now: "1+0 | 0+0 | throws |  | " },
	},
	{
		name: "a whole reply that is not JSON",
		transport: "plain",
		primary: () => H.jsonResponse("{oops"),
		engine: { now: ASKED_AGAIN },
		older: { now: "1+0 | 0+0 | throws |  | " },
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
/** An error the provider reports, as against a chunk the SDK cannot read. */
const PROVIDER_ERRORS = new Set<string>(["503", "overloaded"]);

/** The same for every tail, and whether the parts arrive at once or apart. */
const AFTER_ERROR = {
	/** After a call, a provider error: the fallback is asked. */
	call: {
		engineAtOnce: {
			now: FALLBACK_ANSWERS,
			d: "D2, D6",
			// All at once, the call was announced and its row never closed.
			v6: "2+0 | 1+0 | answered/natural_stop | primary second | call:c1",
			why: WHY.lostTool,
		},
		engineSpaced: {
			now: FALLBACK_ANSWERS,
			d: "D2, D6",
			v6: TOOL_THEN_ANSWER,
			why: WHY.lostTool,
		},
		olderAtOnce: {
			now: OLDER_FALLBACK_ANSWERS,
			d: "D2, D6",
			v6: "1+0 | 1+0 | error |  | call:c1",
			why: WHY.lostTool,
		},
		olderSpaced: {
			now: OLDER_FALLBACK_ANSWERS,
			d: "D2, D6",
			v6: "1+0 | 1+0 | error |  | call:c1 result:c1",
			why: WHY.lostTool,
		},
	},
	/** After a call, a chunk that cannot be read: the same provider, as before. */
	callThenBadChunk: {
		engineAtOnce: {
			now: ASKED_AGAIN,
			d: "D2, D3",
			v6: "2+0 | 1+0 | answered/natural_stop | primary second | call:c1",
			why: WHY.notStarted,
		},
		engineSpaced: {
			now: ASKED_AGAIN,
			d: "D2, D3",
			v6: TOOL_THEN_ANSWER,
			why: WHY.notStarted,
		},
		olderAtOnce: {
			now: "1+0 | 0+0 | error |  | ",
			d: "D2, D3",
			v6: "1+0 | 1+0 | error |  | call:c1",
			why: WHY.notStarted,
		},
		olderSpaced: {
			now: "1+0 | 0+0 | error |  | ",
			d: "D2, D3",
			v6: "1+0 | 1+0 | error |  | call:c1 result:c1",
			why: WHY.notStarted,
		},
	},
	/** After text. */
	text: {
		engine: {
			now: FALLBACK_ANSWERS,
			d: "D6",
			v6: ASKED_AGAIN,
			why: WHY.lost,
		},
		engineBadChunk: { now: ASKED_AGAIN },
		older: { now: "1+0 | 0+0 | error | half | " },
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
	expect(H.line(seen), row.d ?? "must not change").toBe(row.now);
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
			const rows = PROVIDER_ERRORS.has(c.error)
				? AFTER_ERROR.call
				: AFTER_ERROR.callThenBadChunk;
			const row = rows[`${path}${c.gap ? "Spaced" : "AtOnce"}`];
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
				path === "older"
					? AFTER_ERROR.text.older
					: PROVIDER_ERRORS.has(c.error)
						? AFTER_ERROR.text.engine
						: AFTER_ERROR.text.engineBadChunk,
			);
		},
	);
});
