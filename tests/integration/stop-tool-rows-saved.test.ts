// A Stop while a tool runs, through the stream orchestrator down to the saved
// message: the row is closed live and saved, and what a later turn is told about
// the call is what it was told before the row was closed.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
	process.env.MODEL_1_BASEURL = "http://127.0.0.1:8131/v1";
	process.env.MODEL_1_NAME = "fake-model-1";
	process.env.MODEL_1_API_KEY = "k1";
	process.env.MODEL_2_BASEURL = "http://127.0.0.1:8132/v1";
	process.env.MODEL_2_NAME = "fake-model-2";
	process.env.MODEL_2_API_KEY = "k2";
	process.env.PARALLEL_API_KEY = "kp";
});

import { eq } from "drizzle-orm";
import { refreshConfig } from "../../src/lib/server/config-store";
import { db } from "../../src/lib/server/db";
import { activityEvents, adminConfig } from "../../src/lib/server/db/schema";
import { requestActiveChatStreamStop } from "../../src/lib/server/services/chat-turn/active-streams";
import { buildHistoryToolDigest } from "../../src/lib/server/services/chat-turn/conversation-history";
import { buildBaselineDepthMetadata } from "../../src/lib/server/services/chat-turn/depth-metadata";
import { runChatStreamOrchestrator } from "../../src/lib/server/services/chat-turn/stream-orchestrator";
import { createConversation } from "../../src/lib/server/services/conversations";
import { listMessages } from "../../src/lib/server/services/messages";
import { seedWorld, type World } from "./language-capture";

const sse = (parts: unknown[]) =>
	new Response(
		`${parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join("")}data: [DONE]\n\n`,
		{ headers: { "content-type": "text/event-stream" } },
	);
const chunk = (delta: unknown, finish: string | null = null) => ({
	id: "r",
	object: "chat.completion.chunk",
	created: 1,
	model: "fake-model-1",
	choices: [{ index: 0, delta, finish_reason: finish }],
});

let world: World;
let streamId = "";
let chatRequests = 0;
let searches = 0;
/** One search per reply, each under the same call id, as some providers send. */
let repeatsIds = false;

/** The model asks for two searches; the first answers, the second never does. */
async function fakeFetch(input: unknown, init?: RequestInit) {
	const url = String(input instanceof Request ? input.url : input);
	if (url.includes(":8131") && url.endsWith("/chat/completions")) {
		if (!JSON.parse(String(init?.body)).stream)
			return new Response("{}", { status: 500 });
		chatRequests++;
		const asked = repeatsIds
			? [["first question", "second question"][chatRequests - 1]]
			: ["first question", "second question"];
		return sse([
			chunk({
				tool_calls: asked.map((query, index) => ({
					index,
					id: `call-${index + 1}`,
					type: "function",
					function: {
						name: "research_web",
						arguments: JSON.stringify({ query }),
					},
				})),
			}),
			chunk({}, "tool_calls"),
		]);
	}
	if (url.includes("parallel.ai")) {
		searches++;
		if (!String(init?.body).includes("second question"))
			return Response.json({
				search_id: "s",
				results: [
					{
						url: "https://example.com/page",
						title: "Synthetic page",
						excerpts: ["Synthetic evidence."],
					},
				],
			});
		// Stop once the other search has had time to finish.
		setTimeout(
			() => requestActiveChatStreamStop({ streamId, userId: world.userId }),
			300,
		);
		return new Promise<Response>((_, reject) => {
			init?.signal?.addEventListener("abort", () =>
				reject(init.signal?.reason),
			);
		});
	}
	return new Response("{}", { status: 500 });
}

beforeAll(async () => {
	// A worker keeps its database from file to file: a model address another
	// file saved in Administration would beat this one's.
	await db.delete(adminConfig);
	await refreshConfig();
	world = await seedWorld("en");
	vi.stubGlobal("fetch", fakeFetch);
});
afterAll(() => vi.unstubAllGlobals());

/** Sends one message through the orchestrator and reads the whole stream. */
async function stoppedTurn() {
	const conversation = await createConversation(world.userId, "Stopped");
	streamId = `stream-${randomUUID()}`;
	const response = runChatStreamOrchestrator({
		user: { ...world.user(), uiLanguage: "en" },
		turn: {
			conversationId: conversation.id,
			normalizedMessage: "Look both questions up",
			streamId,
			modelId: "model1",
			modelDisplayName: "Fake Model",
			skipPersistUserMessage: false,
			turnOrigin: "send",
			attachmentIds: [],
			linkedSources: [],
			pendingSkill: null,
			reasoningDepth: "thorough",
			thinkingMode: "auto",
			forceWebSearch: false,
			atlasMode: false,
			atlasProfile: null,
			atlasAction: "create",
			parentAtlasId: null,
			clientAtlasTurnId: null,
			depthMetadata: buildBaselineDepthMetadata({
				reasoningDepth: "thorough",
			}),
		},
		upstreamMessage: "Look both questions up",
		downstreamAbortSignal: new AbortController().signal,
		requestStartTime: Date.now(),
	});
	const body = await response.text();

	const frames = body
		.split("\n")
		.filter((line) => line.startsWith("data: {"))
		.map((line) => JSON.parse(line.slice(6)));
	const live = frames
		.filter((frame) => frame.type === "data-tool-call")
		.map((frame) => `${frame.data.callId}:${frame.data.status}`);
	return { conversation, frames, live };
}

describe("a Stop while a tool runs, down to the saved message", () => {
	it("closes the row live and saved, and tells a later turn the call was interrupted", async () => {
		const { conversation, frames, live } = await stoppedTurn();
		expect(searches).toBe(2);
		expect(chatRequests).toBe(1);
		expect(live).toContain("call-1:done");
		expect(live).toContain("call-2:failed");
		expect(
			frames.find((frame) => frame.type === "data-stream-metadata")?.data
				.wasStopped,
		).toBe(true);

		const saved = (await listMessages(conversation.id)).findLast(
			(message) => message.role === "assistant",
		);
		const rows = (saved?.thinkingSegments ?? []).flatMap((segment) =>
			segment.type === "tool_call" ? [segment] : [],
		);
		expect(rows.map((row) => row.status)).toEqual(["done", "failed"]);
		expect(rows[1].metadata?.reasonCode).toBe("stopped");
		expect(buildHistoryToolDigest(rows[1])).toEqual({
			ok: false,
			summary: "The tool call was interrupted before it completed.",
		});

		// The Tools table counts the finished call and not the stopped one.
		const counted = () =>
			db
				.select({ name: activityEvents.name, status: activityEvents.status })
				.from(activityEvents)
				.where(eq(activityEvents.conversationId, conversation.id));
		await vi.waitFor(async () => expect(await counted()).not.toEqual([]));
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(
			(await counted()).filter((row) => row.name === "research_web"),
		).toEqual([{ name: "research_web", status: "done" }]);
	}, 30_000);

	it("closes the row of a later call that repeats an earlier call's id", async () => {
		repeatsIds = true;
		chatRequests = 0;
		searches = 0;
		const { conversation, live } = await stoppedTurn();

		expect(chatRequests).toBe(2);
		expect(live).toEqual([
			"call-1:running",
			"call-1:done",
			"call-1:running",
			"call-1:failed",
		]);
		const saved = (await listMessages(conversation.id)).findLast(
			(message) => message.role === "assistant",
		);
		const rows = (saved?.thinkingSegments ?? []).flatMap((segment) =>
			segment.type === "tool_call" ? [segment] : [],
		);
		expect(rows.map((row) => row.status)).toEqual(["done", "failed"]);
		expect(rows.map((row) => row.input)).toEqual([
			{ query: "first question" },
			{ query: "second question" },
		]);
		expect(rows[1].metadata?.reasonCode).toBe("stopped");
	}, 30_000);
});
