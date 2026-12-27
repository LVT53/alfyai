// What each plain tool hands the model, records and logs when its work
// succeeds, reports a failure, throws, runs out of time or is stopped, and what
// it passes to the work it starts. The certainty recorded for a throw is where
// the read-only flag shows, and the timeout's message is where the time limit
// shows. All text is made up.
import type { ToolExecutionOptions } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "$lib/server/config-store";
import { UserStopReason } from "$lib/server/services/chat-turn/active-streams";
import {
	ImageSearchNotConfiguredError,
	searchImages,
} from "$lib/server/services/image-search";
import { getMemoryContext } from "$lib/server/services/memory-context";
import { ParallelApiError } from "$lib/server/services/parallel-search/client";
import { fetchUrlViaParallel } from "$lib/server/services/parallel-search/fetch-url";
import { researchWebViaParallel } from "$lib/server/services/parallel-search/research";
import { executeCode } from "$lib/server/services/sandbox-execution";
import { resolveSkillInstructionsForUse } from "$lib/server/services/skills/prompt-context";
import { TurnDeadlineReason } from "$lib/server/utils/turn-deadline-reason";
import { runReadArtifactTool } from "./artifact-tools/read";
import { runCalendarTool } from "./calendar";
import { runContactsTool } from "./contacts";
import { runCyclingTool } from "./cycling";
import { runEmailTool } from "./email";
import { runFilesTool } from "./files";
import { createNormalChatTools } from "./index";
import { runLocationTool } from "./location";
import { runMakeImageTool } from "./make-image";
import { runMakeVideoTool } from "./make-video";
import { runMediaTool } from "./media";
import { runPhotosTool } from "./photos";
import { runReposTool } from "./repos";
import { runRoutingTool } from "./routing";
import { withReasonCode } from "./shared";
import { stableStringify } from "./stable-stringify";
import { runTasksTool } from "./tasks";
import { runTeamsTool } from "./teams";
import { toolCallOptions } from "./tool-options.test-helpers";
import { resetToolResultCacheForTests } from "./tool-result-cache";

vi.mock("$lib/server/config-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("$lib/server/config-store")>()),
	getConfig: vi.fn(),
}));
vi.mock("$lib/server/services/analytics", () => ({
	recordParallelUsage: vi.fn(async () => {}),
}));
vi.mock("$lib/server/services/parallel-search/research", () => ({
	researchWebViaParallel: vi.fn(),
}));
vi.mock("$lib/server/services/parallel-search/fetch-url", () => ({
	fetchUrlViaParallel: vi.fn(),
}));
vi.mock("$lib/server/services/sandbox-execution", () => ({
	executeCode: vi.fn(),
}));
vi.mock("$lib/server/services/memory-context", () => ({
	getMemoryContext: vi.fn(),
}));
vi.mock("$lib/server/services/image-search", async (importOriginal) => ({
	...(await importOriginal<
		typeof import("$lib/server/services/image-search")
	>()),
	searchImages: vi.fn(),
}));
vi.mock("$lib/server/services/image-search-analytics/search", () => ({
	startImageSearch: vi.fn(() => null),
	finishImageSearch: vi.fn(),
}));
vi.mock(
	"$lib/server/services/skills/prompt-context",
	async (importOriginal) => ({
		...(await importOriginal<
			typeof import("$lib/server/services/skills/prompt-context")
		>()),
		resolveSkillInstructionsForUse: vi.fn(),
	}),
);
vi.mock("$lib/server/services/vision/model-vision", async (importOriginal) => ({
	...(await importOriginal<
		typeof import("$lib/server/services/vision/model-vision")
	>()),
	modelIdCanSeeImages: vi.fn(async () => false),
}));
vi.mock("./artifact-tools/read", async (importOriginal) => ({
	...(await importOriginal<typeof import("./artifact-tools/read")>()),
	runReadArtifactTool: vi.fn(),
}));
vi.mock("./calendar", async (importOriginal) => ({
	...(await importOriginal<typeof import("./calendar")>()),
	runCalendarTool: vi.fn(),
}));
vi.mock("./contacts", async (importOriginal) => ({
	...(await importOriginal<typeof import("./contacts")>()),
	runContactsTool: vi.fn(),
}));
vi.mock("./cycling", async (importOriginal) => ({
	...(await importOriginal<typeof import("./cycling")>()),
	runCyclingTool: vi.fn(),
}));
vi.mock("./email", async (importOriginal) => ({
	...(await importOriginal<typeof import("./email")>()),
	runEmailTool: vi.fn(),
}));
vi.mock("./files", async (importOriginal) => ({
	...(await importOriginal<typeof import("./files")>()),
	runFilesTool: vi.fn(),
}));
vi.mock("./location", async (importOriginal) => ({
	...(await importOriginal<typeof import("./location")>()),
	runLocationTool: vi.fn(),
}));
vi.mock("./make-image", async (importOriginal) => ({
	...(await importOriginal<typeof import("./make-image")>()),
	runMakeImageTool: vi.fn(),
}));
vi.mock("./make-video", async (importOriginal) => ({
	...(await importOriginal<typeof import("./make-video")>()),
	runMakeVideoTool: vi.fn(),
}));
vi.mock("./media", async (importOriginal) => ({
	...(await importOriginal<typeof import("./media")>()),
	runMediaTool: vi.fn(),
}));
vi.mock("./photos", async (importOriginal) => ({
	...(await importOriginal<typeof import("./photos")>()),
	runPhotosTool: vi.fn(),
}));
vi.mock("./repos", async (importOriginal) => ({
	...(await importOriginal<typeof import("./repos")>()),
	runReposTool: vi.fn(),
}));
vi.mock("./routing", async (importOriginal) => ({
	...(await importOriginal<typeof import("./routing")>()),
	runRoutingTool: vi.fn(),
}));
vi.mock("./tasks", async (importOriginal) => ({
	...(await importOriginal<typeof import("./tasks")>()),
	runTasksTool: vi.fn(),
}));
vi.mock("./teams", async (importOriginal) => ({
	...(await importOriginal<typeof import("./teams")>()),
	runTeamsTool: vi.fn(),
}));

interface Case {
	tool: string;
	/** A label when one tool has more than one case. */
	label?: string;
	input: unknown;
	/** The mocked work the tool starts. */
	work: unknown;
	ok: unknown;
	/** A failure the work reports in its result instead of throwing. */
	inBand?: unknown;
	/** Further thrown errors that the tool tells apart. */
	errors?: Error[];
}

type Mocked = ReturnType<typeof vi.fn>;

const candidate = { id: "c1", title: "Made-up item", sourceType: "tool" };

function connector(
	tool: string,
	work: unknown,
	input: Record<string, unknown>,
	lists: Record<string, unknown[]>,
	extra: Record<string, unknown> = {},
): Case {
	const payload = (success: boolean) => ({
		success,
		name: tool,
		sourceType: "tool",
		action: input.action,
		message: success ? "Found one made-up item" : "No made-up item",
		...Object.fromEntries(
			Object.entries(lists).map(([key, list]) => [key, success ? list : []]),
		),
		citations: [],
	});
	return {
		tool,
		input,
		work,
		ok: { modelPayload: payload(true), candidates: [candidate], ...extra },
		inBand: {
			modelPayload: withReasonCode(payload(false), "needs_reconnect"),
			candidates: [],
		},
	};
}

const webSource = {
	id: "s1",
	title: "Made-up page",
	url: "https://example.com/page",
	snippet: "Made-up words",
};
const webResult = {
	query: "made-up query",
	mode: "search",
	sources: [webSource],
	evidence: [
		{ sourceId: "s1", url: webSource.url, title: "Made-up page", quote: "Q" },
	],
	answerBrief: { markdown: "Made-up brief", sourceCount: 1, evidenceCount: 1 },
};
const emptyWebResult = {
	...webResult,
	sources: [],
	evidence: [],
	readFailure: "read_unavailable",
	answerBrief: { markdown: "", sourceCount: 0, evidenceCount: 0 },
};

const CASES: Case[] = [
	{
		tool: "research_web",
		input: { query: "  made-up query  ", readPages: 0 },
		work: researchWebViaParallel,
		ok: webResult,
		inBand: emptyWebResult,
		errors: [new ParallelApiError("made-up refusal", 500)],
	},
	{
		tool: "fetch_url",
		input: { urls: ["https://example.com/page#part"] },
		work: fetchUrlViaParallel,
		ok: webResult,
		inBand: emptyWebResult,
		errors: [new ParallelApiError("made-up refusal", 500)],
	},
	{
		tool: "fetch_url",
		label: "an address from nowhere",
		input: { urls: ["https://unknown.example/secret"] },
		work: fetchUrlViaParallel,
		ok: webResult,
	},
	{
		tool: "memory_context",
		input: { mode: "persona", query: "made-up question" },
		work: getMemoryContext,
		ok: {
			mode: "persona",
			success: true,
			name: "memory_context",
			sourceType: "memory",
			message: "No made-up memories",
			query: "made-up question",
			items: [],
			candidates: [],
			citations: [],
		},
	},
	{
		tool: "memory_context",
		label: "past chats nobody asked for",
		input: { mode: "history", query: "made-up question" },
		work: getMemoryContext,
		ok: {},
	},
	{
		tool: "image_search",
		input: { query: "made-up picture" },
		work: searchImages,
		ok: [
			{
				url: "https://example.com/picture.png",
				title: "Made-up picture",
				source: "example.com",
				sourcePageUrl: "https://example.com/page",
				provider: "made-up",
			},
		],
		inBand: [],
		errors: [
			new ImageSearchNotConfiguredError(),
			new ParallelApiError("made-up refusal", 402),
		],
	},
	{
		tool: "image_search",
		label: "inspecting an unknown id",
		input: { action: "inspect", resultIds: ["image-search:000000000000"] },
		work: searchImages,
		ok: [],
	},
	{
		tool: "run_python",
		input: { code: "print('made-up')" },
		work: executeCode,
		ok: { stdout: "made-up\n", stderr: "", exitCode: 0 },
		inBand: { stdout: "", stderr: "made-up trace", exitCode: 1 },
	},
	{
		tool: "read_artifact",
		input: { artifactId: "artifact-1" },
		work: runReadArtifactTool,
		ok: {
			modelPayload: { success: true, title: "Made-up" },
			outputSummary: "Read a made-up document",
			metadata: { ok: true, found: true },
		},
	},
	connector(
		"files",
		runFilesTool,
		{ action: "search", query: "x" },
		{
			results: [{ name: "made-up" }],
		},
		{ cards: null },
	),
	connector(
		"calendar",
		runCalendarTool,
		{ action: "list_events" },
		{
			events: [{}],
			busy: [],
		},
	),
	connector("teams", runTeamsTool, { action: "list_teams" }, {}),
	connector(
		"email",
		runEmailTool,
		{ action: "search", query: "x" },
		{
			messages: [{}],
		},
	),
	connector(
		"photos",
		runPhotosTool,
		{ action: "search", query: "x" },
		{
			results: [{}],
		},
		{ viewedCount: 2 },
	),
	connector(
		"media",
		runMediaTool,
		{ action: "search", query: "x" },
		{
			results: [{}],
			libraries: [{}],
			onDeck: [{}],
			librarySearch: [{}],
		},
	),
	connector(
		"location",
		runLocationTool,
		{ action: "current" },
		{
			results: [{}],
		},
	),
	connector(
		"contacts",
		runContactsTool,
		{ action: "search", query: "x" },
		{
			contacts: [{}],
		},
	),
	connector("cycling", runCyclingTool, { action: "rides" }, {}),
	connector("repos", runReposTool, { action: "list_repos" }, { repos: [{}] }),
	connector(
		"tasks",
		runTasksTool,
		{ action: "list_tasks" },
		{
			tasks: [{}],
			projects: [],
		},
	),
	connector(
		"tasks",
		runTasksTool,
		{ action: "list_task_lists" },
		{
			tasks: [],
			projects: [{}, {}],
		},
	),
	{
		tool: "map_route",
		input: { action: "geocode", query: "made-up place" },
		work: runRoutingTool,
		ok: {
			modelPayload: {
				success: true,
				action: "geocode",
				message: "Found a made-up place",
				attribution: "Made-up attribution",
			},
			candidates: [candidate],
			map: { points: [] },
		},
		inBand: {
			modelPayload: {
				success: false,
				action: "geocode",
				message: "No such made-up place",
				attribution: "Made-up attribution",
			},
			candidates: [],
			reason: "place_not_found",
			reasonPlace: "made-up place",
		},
	},
	{
		tool: "make_image",
		input: { prompt: "a made-up shape" },
		work: runMakeImageTool,
		ok: {
			modelPayload: { ok: true, status: "done", retried: true },
			metadata: { ok: true },
		},
		inBand: {
			modelPayload: { ok: false, message: "Made-up refusal" },
			metadata: { ok: false },
		},
	},
	{
		tool: "make_video",
		input: { prompt: "a made-up shape" },
		work: runMakeVideoTool,
		ok: {
			modelPayload: { ok: true, status: "running" },
			metadata: { ok: true },
		},
	},
	{
		tool: "use_skill",
		input: { name: "  made-up skill " },
		work: resolveSkillInstructionsForUse,
		ok: {
			ok: true,
			displayName: "Made-up skill",
			envelope: "Made-up instructions",
			skillId: "skill-1",
			skillOwnership: "user",
		},
		inBand: { ok: false, reason: "disabled" },
	},
];

function stoppedSignal(reason: unknown): AbortSignal {
	const controller = new AbortController();
	controller.abort(reason);
	return controller.signal;
}

/** Signals and functions have no stable form; they are named instead. */
function plain(value: unknown): unknown {
	return JSON.parse(
		JSON.stringify(value, (key, entry) => {
			if (entry instanceof AbortSignal) return "[signal]";
			if (typeof entry === "function") return "[function]";
			if (key === "durationMs") return "[duration]";
			if (entry instanceof Set) return [...entry];
			return entry;
		}) ?? "null",
	);
}

async function call(
	testCase: Case,
	work: (mock: Mocked, controller: AbortController) => void,
	signal?: AbortSignal,
) {
	const mock = testCase.work as Mocked;
	mock.mockReset();
	resetToolResultCacheForTests();
	const controller = new AbortController();
	work(mock, controller);
	const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
	const { tools, recorder, getToolCalls } = createNormalChatTools({
		userId: "user-behaviour",
		conversationId: "conversation-behaviour",
		turnId: "turn-behaviour",
		requestText: "Please read https://example.com/page",
		enabledConnectionCapabilities: new Set([
			"cycling",
			"teams_chat",
			"teams_files",
			"files",
			"calendar",
			"email",
			"photos",
			"media",
			"location",
			"contacts",
			"repos",
			"tasks",
		]),
	});
	const execute = (
		tools as unknown as Record<
			string,
			{
				execute: (
					input: unknown,
					options: ToolExecutionOptions<unknown>,
				) => Promise<unknown>;
			}
		>
	)[testCase.tool].execute;
	const pending = execute(
		testCase.input,
		toolCallOptions("call-1", {
			abortSignal: signal ?? controller.signal,
		}),
	);
	await vi.advanceTimersByTimeAsync(600_000);
	const returned = await pending;
	const result = plain({
		returned,
		// Sorted: the order of a recorded call's keys carries no meaning. The
		// payload's does (the model reads its bytes), so it is left as it is.
		entries: JSON.parse(stableStringify(plain(getToolCalls()))),
		certainty: recorder.getExecutionCertainty?.(returned) ?? null,
		startedWith: mock.mock.calls,
		log: warn.mock.calls,
	});
	warn.mockRestore();
	return result;
}

describe("what a tool's envelope is given", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.mocked(getConfig).mockReturnValue({
			parallelApiKey: "parallel-key",
			parallelBaseUrl: "https://parallel.invalid",
			orsBaseUrl: "http://ors.invalid/ors",
			orsCoverageLabel: "Hungary",
			routingOnDemandEnabled: false,
			geocoderBaseUrl: "http://geocoder.invalid",
			comfyuiUrl: "http://pictures.invalid",
			comfyuiLtxUrl: "http://videos.invalid",
			model1MaxModelContext: 64_000,
			model2MaxModelContext: 200_000,
		} as unknown as ReturnType<typeof getConfig>);
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it.each(
		CASES.map((testCase) => ({
			testCase,
			name: `${testCase.tool}${testCase.label ? `, ${testCase.label}` : ""}`,
		})),
	)("stays the same for $name", async ({ testCase }) => {
		const resolves = (value: unknown) => (mock: Mocked) => {
			mock.mockResolvedValue(value);
		};
		const throws = (error: unknown) => (mock: Mocked) => {
			mock.mockRejectedValue(error);
		};
		const hangs = (mock: Mocked) => {
			mock.mockReturnValue(new Promise(() => {}));
		};
		const abortedWith = (reason: unknown) =>
			call(testCase, (mock, controller) => {
				mock.mockImplementation(() => {
					controller.abort(reason);
					return new Promise(() => {});
				});
			});

		const outcomes: Record<string, unknown> = {
			succeeded: await call(testCase, resolves(testCase.ok)),
			threw: await call(
				testCase,
				throws(new Error("made-up failure at 'quoted words'")),
			),
			timedOut: await call(testCase, hangs),
			stoppedBefore: await call(
				testCase,
				resolves(testCase.ok),
				stoppedSignal(new UserStopReason()),
			),
			stoppedDuring: await abortedWith(new UserStopReason()),
			outOfTime: await abortedWith(new TurnDeadlineReason()),
			abortedOtherwise: await abortedWith("made-up watchdog"),
		};
		if ("inBand" in testCase)
			outcomes.reported = await call(testCase, resolves(testCase.inBand));
		for (const [index, error] of (testCase.errors ?? []).entries())
			outcomes[`threwKind${index}`] = await call(testCase, throws(error));

		// One line per outcome, so a change names the case it is in.
		expect(
			Object.entries(outcomes)
				.map(([name, outcome]) => `${name} ${JSON.stringify(outcome)}`)
				.join("\n"),
		).toMatchSnapshot();
	});
});
