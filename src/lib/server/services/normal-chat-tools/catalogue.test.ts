// The complete tool catalogue, under every registration condition: what each
// turn's model is offered (names, order, descriptions, schemas, exactly as the
// request carries them), and each tool's time limit and read-budget mark. The
// read-only flags are in `envelope-behaviour.test.ts`, which sees their effect.
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { generateText, type ToolSet } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getConfig } from "$lib/server/config-store";
import { resetToolHealthCacheForTests } from "$lib/server/services/tool-health";
import { createNormalChatTools } from "./index";
import { supportsReadResultBudget } from "./model-payload-budget";
import { TOOL_TIMEOUTS_MS } from "./shared";

vi.mock("$lib/server/config-store", async (importOriginal) => ({
	...(await importOriginal<typeof import("$lib/server/config-store")>()),
	getConfig: vi.fn(),
}));

const CONFIG: Record<string, unknown> = {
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
};

const CAPABILITIES = [
	"cycling",
	"teams_chat",
	"teams_channels",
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
] as const;

type Context = Parameters<typeof createNormalChatTools>[0];

const CONTEXT: Context = {
	userId: "user-catalogue",
	conversationId: "conversation-catalogue",
	turnId: "turn-catalogue",
	enabledConnectionCapabilities: new Set(CAPABILITIES),
	routingTransitCoverageLabel: "Budapest",
	explicitPictureFilter: true,
};

function without(...names: string[]): Partial<Context> {
	return {
		enabledConnectionCapabilities: new Set(
			CAPABILITIES.filter((capability) => !names.includes(capability)),
		),
	};
}

const VARIANTS: Array<
	[string, { config?: Record<string, unknown>; context?: Partial<Context> }]
> = [
	["no Parallel key", { config: { parallelApiKey: " " } }],
	["no route server", { config: { orsBaseUrl: " " } }],
	["no route coverage label", { config: { orsCoverageLabel: "" } }],
	["routing on demand", { config: { routingOnDemandEnabled: true } }],
	[
		"routing on demand with no route server and regions loaded",
		{
			config: { orsBaseUrl: "", routingOnDemandEnabled: true },
			context: { routingCoverageLabel: "Austria" },
		},
	],
	["no timetables", { context: { routingTransitCoverageLabel: undefined } }],
	["no picture server", { config: { comfyuiUrl: "" } }],
	["no video server", { config: { comfyuiLtxUrl: "" } }],
	["no explicit-picture filter", { context: { explicitPictureFilter: false } }],
	[
		"explicit-picture filter not said",
		{ context: { explicitPictureFilter: undefined } },
	],
	["a run that can pause", { context: { canPause: true } }],
	...CAPABILITIES.map((capability): [string, { context: Partial<Context> }] => [
		`without ${capability}`,
		{ context: without(capability) },
	]),
	["without any files service", { context: without("files", "teams_files") }],
	[
		"without any Teams capability",
		{ context: without("teams_chat", "teams_channels", "teams_files") },
	],
	[
		"nothing connected",
		{ context: { enabledConnectionCapabilities: undefined } },
	],
];

interface SentTool {
	function: { name: string };
}

/** The `tools` array as a request carries it, read off the request body. */
async function sentBy(tools: ToolSet): Promise<SentTool[]> {
	let sent: SentTool[] = [];
	const provider = createOpenAICompatible({
		name: "catalogue",
		baseURL: "http://model.invalid/v1",
		fetch: async (_input, init) => {
			sent = (JSON.parse(String(init?.body)) as { tools: SentTool[] }).tools;
			return new Response(
				JSON.stringify({
					id: "chatcmpl-catalogue",
					created: 0,
					model: "catalogue",
					choices: [
						{
							index: 0,
							message: { role: "assistant", content: "" },
							finish_reason: "stop",
						},
					],
				}),
				{ status: 200, headers: { "Content-Type": "application/json" } },
			);
		},
	});
	await generateText({
		model: provider.chatModel("catalogue"),
		tools,
		prompt: "catalogue",
		maxRetries: 0,
	});
	return sent;
}

async function catalogue(
	variant: (typeof VARIANTS)[number][1] = {},
): Promise<Array<{ name: string; definition: string }>> {
	vi.mocked(getConfig).mockReturnValue({
		...CONFIG,
		...variant.config,
	} as unknown as ReturnType<typeof getConfig>);
	const { tools } = createNormalChatTools({ ...CONTEXT, ...variant.context });
	const byName: ToolSet = tools;
	return (await sentBy(byName)).map((sent) => {
		const { name } = sent.function;
		return {
			name,
			definition: JSON.stringify({
				sent,
				timeoutMs: TOOL_TIMEOUTS_MS[name],
				readBudgeted: supportsReadResultBudget(byName[name]),
			}),
		};
	});
}

describe("the whole tool catalogue", () => {
	beforeEach(() => {
		resetToolHealthCacheForTests();
	});

	it("is what it was with every condition on", async () => {
		const all = await catalogue();

		expect(all).toHaveLength(27);
		expect(all.map((tool) => tool.definition).join("\n")).toMatchSnapshot();
	});

	it.each(VARIANTS)("is what it was: %s", async (_label, variant) => {
		const all = new Map(
			(await catalogue()).map((tool) => [tool.name, tool.definition]),
		);
		const now = await catalogue(variant);

		expect({
			names: now.map((tool) => tool.name),
			changed: now
				.filter((tool) => all.get(tool.name) !== tool.definition)
				.map((tool) => tool.definition),
		}).toMatchSnapshot();
	});
});
