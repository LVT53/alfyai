// @vitest-environment node
// @self-contained: reads its generated video and image outputs in a temporary workdir. Migration changes select the full suite.
//
// The video kind's handler through the engine's own `drain`, against a real
// fake ComfyUI on a loopback port. The database is a migrated file; the clip
// and the picture files go to a temp working directory. ffmpeg is the real
// one: the poster and the checked frames are decoded from the fake's mp4 the
// same way production decodes LTX's.

import { existsSync, readdirSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { desc, eq } from "drizzle-orm";
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import * as schema from "$lib/server/db/schema";
import { warmModules } from "$lib/server/testing/warm-modules";
import {
	parseVideoVersionBody,
	serializeVideoVersionBody,
} from "$lib/shared/artifacts/video-body";
import {
	LTX_TEXT_ENCODER,
	LTX_TEXT_ENCODER_ALT,
	LTX_VIDEO_UNET_ALT,
} from "../comfyui/ltx-spec";
import {
	createFakeComfyUi,
	FAKE_VIDEO_BYTES,
	type FakeComfyUi,
	type FakeComfyUiOptions,
} from "../comfyui/testing/fake-comfyui";
import { createImageFixture, type ImageFixture } from "../testing/fixture";
import { setMediaTimeoutMsForTests } from "./media";
import { parseVideoCheckpoint, type VideoTakeRequest } from "./request";
import {
	makeTestClip,
	makeTestClipWithFrameAt,
	probeTags,
	remuxWithMetadata,
} from "./testing/video-clip";

const userId = "user-1";
const conversationId = "conv-1";

type Graph = Record<
	string,
	{ class_type: string; inputs: Record<string, unknown> }
>;

let fixture: ImageFixture;
let workdir: string;
let fake: FakeComfyUi | null = null;
let qwen: FakeComfyUi | null = null;
let h3: FakeComfyUi | null = null;

beforeAll(async () => {
	await warmModules([
		() => import("./video-job"),
		() => import("./runner"),
		() => import("./media"),
		() => import("../files"),
		() => import("../idle-free"),
		() => import("$lib/server/services/artifacts"),
		() => import("$lib/server/services/jobs"),
	]);
}, 60_000);

beforeEach(async () => {
	fixture = createImageFixture("video-runner");
	fixture.seedUser(userId);
	fixture.seedConversation(conversationId, userId);
	workdir = await mkdtemp(join(tmpdir(), "video-runner-"));
	vi.spyOn(process, "cwd").mockReturnValue(workdir);
	process.env.DATABASE_PATH = fixture.dbPath;
	process.env.IMAGE_EXPLICIT_FILTER_ENABLED = "true";
	vi.resetModules();
});

afterEach(async () => {
	try {
		const { resetJobsForTests } = await import("$lib/server/services/jobs");
		resetJobsForTests();
	} catch {
		// The engine was never imported.
	}
	await fake?.close();
	fake = null;
	await qwen?.close();
	qwen = null;
	await h3?.close();
	h3 = null;
	delete process.env.COMFYUI_LTX_URL;
	delete process.env.COMFYUI_URL;
	delete process.env.COMFYUI_H3_URL;
	delete process.env.IMAGE_EXPLICIT_FILTER_ENABLED;
	try {
		const { sqlite } = await import("$lib/server/db");
		sqlite.close();
	} catch {
		// The database module was never imported.
	}
	fixture.cleanup();
	vi.restoreAllMocks();
	await rm(workdir, { recursive: true, force: true });
});

async function startLtx(
	options: FakeComfyUiOptions = {},
): Promise<FakeComfyUi> {
	fake = await createFakeComfyUi(options);
	process.env.COMFYUI_LTX_URL = fake.baseUrl;
	return fake;
}

function request(overrides: Partial<VideoTakeRequest> = {}): VideoTakeRequest {
	return {
		v: 1,
		prompt: "the harbour at dusk, a slow tide",
		durationSeconds: 5,
		sourceFileId: "still-1",
		fromText: false,
		title: "Harbour at dusk",
		summary: null,
		artifactId: null,
		explicitVariant: false,
		...overrides,
	};
}

async function storeStill(width = 1920, height = 1080): Promise<string> {
	const sharp = (await import("sharp")).default;
	const png = await sharp({
		create: {
			width,
			height,
			channels: 3,
			background: { r: 40, g: 90, b: 140 },
		},
	})
		.png()
		.toBuffer();
	const { storeImageFile } = await import("../files");
	const file = await storeImageFile({
		userId,
		conversationId,
		role: "input",
		png,
	});
	return file.id;
}

async function queueTake(
	overrides: Partial<VideoTakeRequest> = {},
	seed = 1001,
): Promise<string> {
	const stillId = await storeStill();
	const { enqueueVideoTake } = await import("./video-job");
	const { takeId } = await enqueueVideoTake({
		userId,
		conversationId,
		artifactId: null,
		toolCallId: "call-1",
		origin: "turn",
		retryOf: null,
		request: request({ sourceFileId: stillId, ...overrides }),
		seed,
	});
	return takeId;
}

async function drainVideoTakes(): Promise<void> {
	const { drain } = await import("$lib/server/services/jobs");
	const { videoJob } = await import("./video-job");
	await drain(videoJob);
}

async function readTake(takeId: string) {
	const { db } = await import("$lib/server/db");
	const row = db
		.select()
		.from(schema.videoJobs)
		.where(eq(schema.videoJobs.id, takeId))
		.get();
	if (!row) throw new Error(`No take ${takeId}`);
	return row;
}

async function until<T>(
	read: () => Promise<T> | T,
	done: (value: T) => boolean,
	timeoutMs = 15_000,
): Promise<T> {
	const started = Date.now();
	for (;;) {
		const value = await read();
		if (done(value)) return value;
		if (Date.now() - started > timeoutMs) {
			throw new Error(`Gave up waiting; last value: ${JSON.stringify(value)}`);
		}
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
}

function promptRequests(server: FakeComfyUi) {
	return server.requests.filter(
		(request) => request.method === "POST" && request.path === "/prompt",
	);
}

function graphOf(request: { json?: unknown }): Graph {
	return (request.json as { prompt: Graph }).prompt;
}

function nodeOfType(
	graph: Graph,
	type: string,
	index = 0,
): { class_type: string; inputs: Record<string, unknown> } {
	const found = Object.values(graph).filter((node) => node.class_type === type)[
		index
	];
	if (!found) throw new Error(`No ${type} node at ${index}`);
	return found;
}

/**
 * Polls the take's finish time while it runs, keeping each distinct value with
 * the phase and the phase's stamp it was read with. The card counts down to
 * this, so it is the sequence the person's countdown follows.
 */
async function recordEta(
	takeId: string,
	run: () => Promise<void>,
): Promise<
	Array<{ etaAt: number; phase: string | null; phaseAt: number | null }>
> {
	const samples: Array<{
		etaAt: number;
		phase: string | null;
		phaseAt: number | null;
	}> = [];
	const finished = run();
	let done = false;
	const settled = finished.finally(() => {
		done = true;
	});
	while (!done) {
		const row = await readTake(takeId);
		if (row.etaAt !== null && samples.at(-1)?.etaAt !== row.etaAt) {
			samples.push({
				etaAt: row.etaAt,
				phase: row.phase,
				phaseAt: row.phaseAt,
			});
		}
		await new Promise((resolve) => setTimeout(resolve, 10));
	}
	await settled;
	return samples;
}

/** The clip rows of a chat: the source still lives in the same table. */
async function storedClips() {
	const { db } = await import("$lib/server/db");
	const rows = await db
		.select()
		.from(schema.imageFiles)
		.where(eq(schema.imageFiles.conversationId, conversationId));
	return rows.filter((row) => row.storagePath.endsWith(".mp4"));
}

async function clipBytes(fileId: string): Promise<Uint8Array> {
	const { db } = await import("$lib/server/db");
	const [row] = await db
		.select()
		.from(schema.imageFiles)
		.where(eq(schema.imageFiles.id, fileId))
		.limit(1);
	if (!row) throw new Error("No stored clip");
	return new Uint8Array(await readFile(join(workdir, row.storagePath)));
}

async function artifactOf(fileId: string) {
	const { db } = await import("$lib/server/db");
	const [file] = await db
		.select({ artifactId: schema.imageFiles.artifactId })
		.from(schema.imageFiles)
		.where(eq(schema.imageFiles.id, fileId))
		.limit(1);
	if (!file?.artifactId) return null;
	const [artifact] = await db
		.select()
		.from(schema.artifacts)
		.where(eq(schema.artifacts.id, file.artifactId))
		.limit(1);
	if (!artifact) return null;
	const versions = await db
		.select()
		.from(schema.artifactVersions)
		.where(eq(schema.artifactVersions.artifactId, artifact.id))
		.orderBy(desc(schema.artifactVersions.versionNumber));
	return { artifact, newest: versions[0] ?? null };
}

/** A clip's three files; the source still is not one of them. */
function clipFilesOnDisk(clipId: string): string[] {
	const dir = join(workdir, "data", "image-files", conversationId);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => name.startsWith(clipId))
		.sort();
}

/** Every file a refused take must not leave: no clip, no poster, no thumb. */
function clipFilesAnyOnDisk(): string[] {
	const dir = join(workdir, "data", "image-files", conversationId);
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter(
		(name) =>
			name.endsWith(".mp4") ||
			name.endsWith(".poster.webp") ||
			name.endsWith(".thumb.webp"),
	);
}

async function renderCheckpointedPrompt(
	server: FakeComfyUi,
	takeId: string,
	promptId: string,
): Promise<unknown> {
	const { createComfyUiClient } = await import("../comfyui/client");
	const { buildLtxVideoGraph } = await import("../comfyui/ltx-templates");
	const sharp = (await import("sharp")).default;
	const { readImageFileBytes, getImageFile } = await import("../files");
	const stillId = JSON.parse((await readTake(takeId)).requestJson)
		.sourceFileId as string;
	const still = await getImageFile({
		userId,
		fileId: stillId,
		conversationId,
	});
	if (!still) throw new Error("No source still");
	const png = await sharp(await readImageFileBytes(still, "full"))
		.resize(1280, 960)
		.png()
		.toBuffer();
	const client = createComfyUiClient({ baseUrl: server.baseUrl, pollMs: 20 });
	try {
		const ref = await client.uploadImage(png, `${takeId}-1.png`);
		await client.submit(
			buildLtxVideoGraph({
				prompt: "the harbour at dusk, a slow tide",
				seed: 1001,
				width: 1280,
				height: 704,
				image: ref.filename,
				frames: 241,
				variant: "standard",
			}),
			{ promptId },
		);
		const refs = await client.followVideo(promptId, {
			signal: new AbortController().signal,
			deadlineMs: 10_000,
			onEvent: () => undefined,
		});
		return refs[0] ?? null;
	} finally {
		client.close();
	}
}

/** Posts the take's prompt the way an earlier attempt did, without following it. */
async function submitEarlierPrompt(
	server: FakeComfyUi,
	takeId: string,
	promptId: string,
): Promise<void> {
	const { createComfyUiClient } = await import("../comfyui/client");
	const { buildLtxVideoGraph } = await import("../comfyui/ltx-templates");
	const sharp = (await import("sharp")).default;
	const png = await sharp({
		create: {
			width: 1280,
			height: 704,
			channels: 3,
			background: { r: 40, g: 90, b: 140 },
		},
	})
		.png()
		.toBuffer();
	const client = createComfyUiClient({ baseUrl: server.baseUrl, pollMs: 20 });
	try {
		const ref = await client.uploadImage(png, `${takeId}-1.png`);
		await client.submit(
			buildLtxVideoGraph({
				prompt: "the harbour at dusk, a slow tide",
				seed: 1001,
				width: 1280,
				height: 704,
				image: ref.filename,
				frames: 121,
				variant: "standard",
			}),
			{ promptId },
		);
	} finally {
		client.close();
	}
}

async function writeCheckpoint(takeId: string, checkpoint: unknown) {
	const { db } = await import("$lib/server/db");
	db.update(schema.videoJobs)
		.set({ checkpoint: JSON.stringify(checkpoint) })
		.where(eq(schema.videoJobs.id, takeId))
		.run();
}

describe("a 5 second take", () => {
	it("submits one LTX graph at the size derived from the still and settles to a stored clip", async () => {
		const server = await startLtx();
		const takeId = await queueTake();
		await drainVideoTakes();

		const take = await readTake(takeId);
		expect(take.status).toBe("succeeded");
		expect(take.resultFileId).not.toBeNull();

		const posts = promptRequests(server);
		expect(posts).toHaveLength(1);
		const graph = graphOf(posts[0]);
		// A 16:9 still -> 1280 x 704, first pass at half (the measured 720p
		// product size: 720 snaps DOWN to 704, a multiple of 32).
		expect(nodeOfType(graph, "EmptyLTXVLatentVideo").inputs).toMatchObject({
			width: 640,
			height: 352,
			length: 121,
		});
		expect(nodeOfType(graph, "VAELoader").inputs.vae_name).toBe(
			"ltx-2.5-video-vae-conv-bf16.safetensors",
		);
		expect(nodeOfType(graph, "ManualSigmas").inputs.sigmas).toBe(
			"1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0",
		);
		expect(nodeOfType(graph, "CLIPTextEncode").inputs.text).toBe(
			"the harbour at dusk, a slow tide",
		);
		expect(
			server.requests.filter((request) => request.path === "/upload/image"),
		).toHaveLength(1);

		const clips = await storedClips();
		expect(clips).toHaveLength(1);
		const clip = clips[0];
		if (!clip) throw new Error("The take stored no clip");
		expect(clip.durationMs).toBe(5000);
		expect(clip.width).toBe(64);
		expect(clip.height).toBe(64);
		expect(clipFilesOnDisk(clip.id)).toEqual(
			[
				`${clip.id}.mp4`,
				`${clip.id}.poster.webp`,
				`${clip.id}.thumb.webp`,
			].sort(),
		);

		const artifact = await artifactOf(clip.id);
		expect(artifact?.artifact.metadataJson).toContain('"artifactType":"video"');
		expect(artifact?.artifact.name).toBe("Harbour at dusk");
		expect(parseVideoVersionBody(artifact?.newest?.body ?? null)).toMatchObject(
			{
				fileId: clip.id,
				durationMs: 5000,
				sourceFileId: JSON.parse(take.requestJson).sourceFileId,
			},
		);
	});

	it("sends a portrait still's shape as 352 x 640 first-pass", async () => {
		const server = await startLtx();
		const stillId = await storeStill(1080, 1920);
		const { enqueueVideoTake } = await import("./video-job");
		const { takeId } = await enqueueVideoTake({
			userId,
			conversationId,
			artifactId: null,
			toolCallId: "call-1",
			origin: "turn",
			retryOf: null,
			request: request({ sourceFileId: stillId }),
			seed: 1001,
		});
		await drainVideoTakes();
		expect((await readTake(takeId)).status).toBe("succeeded");
		expect(
			nodeOfType(graphOf(promptRequests(server)[0]), "EmptyLTXVLatentVideo")
				.inputs,
		).toMatchObject({ width: 352, height: 640 });
	});
});

// A text take's row has no source still, and its graph has no image path.
describe("a take from text", () => {
	const types = (graph: Graph) =>
		Object.values(graph).map((node) => node.class_type);

	it("submits the alt graph with no image path and uploads no still", async () => {
		const server = await startLtx();
		const takeId = await queueTake({
			fromText: true,
			sourceFileId: null,
			explicitVariant: true,
		});
		await drainVideoTakes();

		const take = await readTake(takeId);
		expect(take.status).toBe("succeeded");
		expect(promptRequests(server)).toHaveLength(1);
		const graph = graphOf(promptRequests(server)[0]);
		expect(types(graph)).not.toContain("LoadImage");
		expect(
			types(graph).filter((type) => type === "LTXVImgToVideoInplace"),
		).toHaveLength(0);
		// No still to take an aspect from: the 16:9 product size, halved.
		expect(nodeOfType(graph, "EmptyLTXVLatentVideo").inputs).toMatchObject({
			width: 640,
			height: 352,
			length: 121,
		});
		expect(nodeOfType(graph, "UNETLoader").inputs.unet_name).toBe(
			LTX_VIDEO_UNET_ALT,
		);
		expect(nodeOfType(graph, "CLIPLoader").inputs.clip_name).toBe(
			LTX_TEXT_ENCODER_ALT,
		);
		expect(
			server.requests.filter((request) => request.path === "/upload/image"),
		).toHaveLength(0);

		const clip = (await storedClips())[0];
		if (!clip) throw new Error("The take stored no clip");
		const artifact = await artifactOf(clip.id);
		expect(
			parseVideoVersionBody(artifact?.newest?.body ?? null)?.sourceFileId,
		).toBeNull();
	});

	it("keeps the image path for a picture take", async () => {
		const server = await startLtx();
		await queueTake({ fromText: false });
		await drainVideoTakes();

		const graph = graphOf(promptRequests(server)[0]);
		expect(types(graph)).toContain("LoadImage");
		expect(
			types(graph).filter((type) => type === "LTXVImgToVideoInplace"),
		).toHaveLength(2);
		expect(
			server.requests.filter((request) => request.path === "/upload/image"),
		).toHaveLength(1);
	});
});

describe("a 10 second take", () => {
	it("submits one 241-frame graph", async () => {
		const server = await startLtx();
		const takeId = await queueTake({ durationSeconds: 10 });
		await drainVideoTakes();

		expect((await readTake(takeId)).status).toBe("succeeded");
		const posts = promptRequests(server);
		expect(posts).toHaveLength(1);
		for (const post of posts) {
			const graph = graphOf(post);
			expect(nodeOfType(graph, "EmptyLTXVLatentVideo").inputs).toMatchObject({
				width: 640,
				height: 352,
				length: 241,
			});
			expect(
				nodeOfType(graph, "LTXVEmptyLatentAudio").inputs.frames_number,
			).toBe(241);
		}
	});

	it("stores one ten second clip from one prompt", async () => {
		const server = await startLtx();
		const takeId = await queueTake({ durationSeconds: 10 });
		await drainVideoTakes();

		expect((await readTake(takeId)).status).toBe("succeeded");
		expect(promptRequests(server)).toHaveLength(1);
		const clips = await storedClips();
		expect(clips).toHaveLength(1);
		const clip = clips[0];
		if (!clip) throw new Error("The take stored no clip");
		expect(clip.durationMs).toBe(10000);
	});

	it("renders an old row's continuation prompt on its single prompt", async () => {
		const server = await startLtx();
		const takeId = await queueTake({
			durationSeconds: 10,
			continuationPrompt: "The tide pulls back across the sand.",
		});
		await drainVideoTakes();

		expect((await readTake(takeId)).status).toBe("succeeded");
		const posts = promptRequests(server);
		expect(posts).toHaveLength(1);
		expect(nodeOfType(graphOf(posts[0]), "CLIPTextEncode").inputs.text).toBe(
			"the harbour at dusk, a slow tide",
		);
	});
});

describe("the engine variant", () => {
	const guiders = (graph: Graph) =>
		Object.values(graph).filter(
			(node) => node.class_type === "LTXVDualCFGGuider",
		);
	const loras = (graph: Graph) =>
		Object.values(graph).filter(
			(node) => node.class_type === "LoraLoaderModelOnly",
		);

	it("builds the second variant's graph from the take's row", async () => {
		const server = await startLtx();
		await queueTake({ explicitVariant: true });
		await drainVideoTakes();
		const graph = graphOf(promptRequests(server)[0]);
		expect(guiders(graph)).toHaveLength(2);
		for (const guider of guiders(graph)) {
			expect(guider.inputs.model).toEqual(["1", 0]);
		}
		expect(loras(graph)).toHaveLength(0);
		expect(nodeOfType(graph, "UNETLoader").inputs.unet_name).toBe(
			LTX_VIDEO_UNET_ALT,
		);
		expect(nodeOfType(graph, "CLIPLoader").inputs.clip_name).toBe(
			LTX_TEXT_ENCODER_ALT,
		);
	});

	it("keeps the standard graph for a take whose row says so", async () => {
		const server = await startLtx();
		await queueTake({ explicitVariant: false });
		await drainVideoTakes();
		const graph = graphOf(promptRequests(server)[0]);
		expect(loras(graph)).toHaveLength(0);
		for (const guider of guiders(graph)) {
			expect(guider.inputs.model).toEqual(["1", 0]);
		}
		expect(nodeOfType(graph, "CLIPLoader").inputs.clip_name).toBe(
			LTX_TEXT_ENCODER,
		);
	});

	it("renders a 10 s alt take in one 241-frame pass from the row", async () => {
		// The server first: the runtime config is read when its module is first
		// imported, and importing the policy pulls it in.
		const server = await startLtx();
		const policy = await import("../picture-check/policy");
		const variantLookup = vi.spyOn(policy, "isExplicitVariantAllowedFor");
		await queueTake({ explicitVariant: true, durationSeconds: 10 });
		await drainVideoTakes();
		const posts = promptRequests(server);
		expect(posts).toHaveLength(1);
		const graph = graphOf(posts[0]);
		expect(loras(graph)).toHaveLength(0);
		expect(nodeOfType(graph, "UNETLoader").inputs.unet_name).toBe(
			LTX_VIDEO_UNET_ALT,
		);
		expect(nodeOfType(graph, "CLIPLoader").inputs.clip_name).toBe(
			LTX_TEXT_ENCODER_ALT,
		);
		expect(nodeOfType(graph, "EmptyLTXVLatentVideo").inputs).toMatchObject({
			length: 241,
		});
		expect(nodeOfType(graph, "LTXVEmptyLatentAudio").inputs.frames_number).toBe(
			241,
		);
		for (const guider of guiders(graph)) {
			expect(guider.inputs.model).toEqual(["1", 0]);
		}
		// The row decides the engine and the frame count: the fixture person's
		// live value is the opposite, so a lookup here would build the other graph.
		expect(variantLookup).not.toHaveBeenCalled();
	});

	it("frees the other engines before an alt take submits", async () => {
		qwen = await createFakeComfyUi();
		h3 = await createFakeComfyUi();
		process.env.COMFYUI_URL = qwen.baseUrl;
		process.env.COMFYUI_H3_URL = h3.baseUrl;
		const server = await startLtx();
		// The prompt is parked as soon as it is recorded, so everything the
		// runner does before the POST has already happened when it is seen.
		server.holdRequests("/prompt", true);
		await queueTake({ explicitVariant: true });
		const draining = drainVideoTakes();
		try {
			await until(
				() => promptRequests(server).length,
				(count) => count >= 1,
			);
			const frees = (target: FakeComfyUi) =>
				target.requests.filter((request) => request.path === "/free").length;
			expect(frees(qwen)).toBe(1);
			expect(frees(h3)).toBe(1);
			expect(frees(server)).toBe(0);
		} finally {
			server.holdRequests("/prompt", false);
			await draining;
		}
	});
});

describe("resume", () => {
	it("follows a checkpointed prompt id instead of submitting the take again", async () => {
		const server = await startLtx();
		const takeId = await queueTake({ durationSeconds: 10 });
		await renderCheckpointedPrompt(server, takeId, "checkpointed-prompt");
		await writeCheckpoint(takeId, {
			promptId: "checkpointed-prompt",
			media: null,
		});

		await drainVideoTakes();

		expect((await readTake(takeId)).status).toBe("succeeded");
		// The one POST is the test's: the runner followed it, never submitted.
		expect(promptRequests(server)).toHaveLength(1);
		expect((await storedClips())[0]?.durationMs).toBe(10000);
	});

	it("re-renders once when ComfyUI no longer knows the checkpointed prompt", async () => {
		const server = await startLtx();
		const takeId = await queueTake();
		await writeCheckpoint(takeId, {
			promptId: "forgotten-by-a-restart",
			media: null,
		});

		await drainVideoTakes();

		expect((await readTake(takeId)).status).toBe("succeeded");
		expect(promptRequests(server)).toHaveLength(1);
	});

	it("writes the prompt id as the checkpoint before it posts", async () => {
		const server = await startLtx();
		server.holdRequests("/prompt", true);
		const takeId = await queueTake();
		const draining = drainVideoTakes();
		const checkpointed = await until(
			async () => (await readTake(takeId)).checkpoint,
			(value) => value !== null,
		);
		const checkpoint = parseVideoCheckpoint(checkpointed);
		expect(checkpoint?.promptId).toBeTruthy();
		server.holdRequests("/prompt", false);
		await draining;
		expect((await readTake(takeId)).status).toBe("succeeded");
		expect(server.prompts.has(checkpoint?.promptId ?? "")).toBe(true);
	});
});

describe("Stop", () => {
	it.each(["submitted", "starting", "rendering", "finishing"] as const)(
		"settles a take stopped at %s and leaves no clip",
		async (phase) => {
			const server = await startLtx({
				steps: 30,
				stepDelayMs: 40,
				startDelayMs: phase === "submitted" ? 0 : 300,
			});
			if (phase === "submitted") server.holdRequests("/prompt", true);
			if (phase === "finishing") server.holdRequests("/view", true);
			const takeId = await queueTake();
			const draining = drainVideoTakes();
			await until(
				async () => (await readTake(takeId)).phase,
				(value) => value === phase,
			);
			const { cancelVideoTake } = await import("./video-job");
			expect(await cancelVideoTake(userId, takeId)).toBe(true);
			server.holdRequests("/prompt", false);
			server.holdRequests("/view", false);
			await draining;

			const take = await readTake(takeId);
			expect(take.status).toBe("cancelled");
			expect(take.resultFileId).toBeNull();
			expect(clipFilesAnyOnDisk()).toEqual([]);
			expect(await storedClips()).toHaveLength(0);
		},
	);
});

describe("Stop after a restart", () => {
	it("interrupts the prompt a resumed take follows", async () => {
		// The prompt an earlier attempt posted is still rendering on the GPU
		// when the app comes back: the new attempt follows it from the checkpoint.
		const server = await startLtx({ hangAfterPromptCount: 0 });
		const takeId = await queueTake();
		await submitEarlierPrompt(server, takeId, "posted-before-the-restart");
		await writeCheckpoint(takeId, {
			promptId: "posted-before-the-restart",
			media: null,
		});
		const draining = drainVideoTakes();
		await until(
			async () => (await readTake(takeId)).status,
			(status) => status === "running",
		);

		const { cancelVideoTake } = await import("./video-job");
		expect(await cancelVideoTake(userId, takeId)).toBe(true);
		await draining;

		expect((await readTake(takeId)).status).toBe("cancelled");
		// The prompt on the GPU was interrupted, and nothing was posted again.
		expect(
			server.requests.some(
				(request) =>
					request.method === "POST" &&
					request.path === "/interrupt" &&
					(request.json as { prompt_id?: string } | undefined)?.prompt_id ===
						"posted-before-the-restart",
			),
		).toBe(true);
		expect(promptRequests(server)).toHaveLength(1);
		server.releaseHanging();
		await until(
			() => server.prompts.get("posted-before-the-restart"),
			(status) => status === "failed",
		);
	});
});

describe("a ComfyUI that restarts mid-render", () => {
	it("renders the take once more and still lands the clip", async () => {
		// A reload: the server goes dark, then comes back having forgotten the
		// prompt it was rendering (its own restart, a deploy on the GPU box).
		const server = await startLtx({ steps: 30, stepDelayMs: 40 });
		const takeId = await queueTake();
		const draining = drainVideoTakes();
		await until(
			async () => (await readTake(takeId)).phase,
			(phase) => phase === "rendering",
		);
		server.outage(300);
		await draining;

		const take = await readTake(takeId);
		expect([take.status, take.errorCode]).toEqual(["succeeded", null]);
		expect(promptRequests(server)).toHaveLength(2);
		expect((await storedClips())[0]?.durationMs).toBe(5000);
	});
});

describe("a take that fails while its prompt is on the GPU", () => {
	it("stops the prompt when the render deadline runs out", async () => {
		// A wedged render: ComfyUI keeps the prompt running past the take's time.
		const server = await startLtx({ hangAfterPromptCount: 0 });
		const { setVideoRenderDeadlineMsForTests } = await import("./request");
		setVideoRenderDeadlineMsForTests(1_500);
		try {
			const takeId = await queueTake();
			await drainVideoTakes();

			const take = await readTake(takeId);
			expect([take.status, take.errorCode]).toEqual([
				"failed",
				"video_render_timeout",
			]);
			// The ledger says the GPU is free, so the GPU must be: the prompt the
			// take posted is interrupted rather than left rendering for nobody.
			const posted = promptRequests(server)[0]?.json as
				| { prompt_id?: string }
				| undefined;
			expect(posted?.prompt_id).toBeTruthy();
			expect(
				server.requests.some(
					(request) =>
						request.method === "POST" &&
						request.path === "/interrupt" &&
						(request.json as { prompt_id?: string } | undefined)?.prompt_id ===
							posted?.prompt_id,
				),
			).toBe(true);
		} finally {
			setVideoRenderDeadlineMsForTests(undefined);
			server.releaseHanging();
		}
	});
});

describe("the explicit-picture filter", () => {
	it("blocks a clip whose sampled frames are explicit and stores nothing", async () => {
		const explicit = await makeTestClip({ colour: "#ff00ff", seconds: 5 });
		await startLtx({ videoBytes: explicit });
		const takeId = await queueTake();
		await drainVideoTakes();
		const take = await readTake(takeId);
		expect(take.status).toBe("failed");
		expect(take.errorCode).toBe("video_blocked");
		expect(take.retryable).toBe(false);
		expect(take.resultFileId).toBeNull();
		expect(await storedClips()).toHaveLength(0);
		expect(clipFilesAnyOnDisk()).toEqual([]);
	});

	it("fails closed when a frame cannot be checked", async () => {
		const unavailable = await makeTestClip({
			colour: "#00ffff",
			seconds: 5,
		});
		await startLtx({ videoBytes: unavailable });
		const takeId = await queueTake();
		await drainVideoTakes();
		const take = await readTake(takeId);
		expect(take.errorCode).toBe("video_unchecked");
		expect(take.retryable).toBe(true);
		expect(take.resultFileId).toBeNull();
		expect(clipFilesAnyOnDisk()).toEqual([]);
	});

	it("classifies every frame of the clip, not a sample", async () => {
		await startLtx();
		await queueTake();
		const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
		await drainVideoTakes();
		// 120 frames in batches of 16 = 8 checks (and 8 inference runs), never 120.
		expect(
			info.mock.calls.filter(
				([message]) => message === "[IMAGES] Picture check",
			),
		).toHaveLength(8);
	});

	it("blocks an explicit frame at the old 50% sample point", async () => {
		const clip = await makeTestClipWithFrameAt({
			frameIndex: 60,
			colour: "#ff00ff",
		});
		await startLtx({ videoBytes: clip });
		const takeId = await queueTake();
		await drainVideoTakes();
		const take = await readTake(takeId);
		expect(take.status).toBe("failed");
		expect(take.errorCode).toBe("video_blocked");
		expect(take.resultFileId).toBeNull();
		await expect(storedClips()).resolves.toHaveLength(0);
		expect(clipFilesAnyOnDisk()).toEqual([]);
	});

	it("blocks an explicit frame BETWEEN the old sample points (frame 37 of 121)", async () => {
		const clip = await makeTestClipWithFrameAt({
			frameIndex: 37,
			colour: "#ff00ff",
		});
		await startLtx({ videoBytes: clip });
		const takeId = await queueTake();
		await drainVideoTakes();
		const take = await readTake(takeId);
		expect(take.status).toBe("failed");
		expect(take.errorCode).toBe("video_blocked");
		expect(take.resultFileId).toBeNull();
		await expect(storedClips()).resolves.toHaveLength(0);
		expect(clipFilesAnyOnDisk()).toEqual([]);
	});
});

describe("GPU memory ownership", () => {
	it("frees every other engine before submitting, never the LTX server", async () => {
		qwen = await createFakeComfyUi();
		h3 = await createFakeComfyUi();
		process.env.COMFYUI_URL = qwen.baseUrl;
		process.env.COMFYUI_H3_URL = h3.baseUrl;
		const server = await startLtx();
		const takeId = await queueTake();
		await drainVideoTakes();
		expect((await readTake(takeId)).status).toBe("succeeded");
		const frees = (target: FakeComfyUi) =>
			target.requests.filter((request) => request.path === "/free").length;
		expect(frees(qwen)).toBe(1);
		expect(frees(h3)).toBe(1);
		expect(frees(server)).toBe(0);
	});
});

describe("an exempt person", () => {
	it("never runs the classifier and never decodes the check stream", async () => {
		const { db } = await import("$lib/server/db");
		db.update(schema.users)
			.set({ explicitPictureFilterExempt: true })
			.where(eq(schema.users.id, userId))
			.run();
		await startLtx();
		const classifier = await import("../picture-check/classifier");
		const classify = vi.spyOn(classifier, "classifyPictureFrames");
		const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
		const takeId = await queueTake();
		await drainVideoTakes();
		expect((await readTake(takeId)).status).toBe("succeeded");
		// The decision is made once in the runner: no frames are decoded for the
		// check and the classifier is never entered.
		expect(classify).not.toHaveBeenCalled();
		expect(
			info.mock.calls.filter(
				([message]) => message === "[IMAGES] Picture check",
			),
		).toHaveLength(0);
		expect(await storedClips()).toHaveLength(1);
	});

	it("still runs the classifier in batches for a filtered person", async () => {
		await startLtx();
		const classifier = await import("../picture-check/classifier");
		const classify = vi.spyOn(classifier, "classifyPictureFrames");
		const takeId = await queueTake();
		await drainVideoTakes();
		expect((await readTake(takeId)).status).toBe("succeeded");
		// 120 frames in batches of 16 = 8 runs.
		expect(classify).toHaveBeenCalledTimes(8);
	});
});

describe("the media phase's own deadline", () => {
	it("fails a take whose ffmpeg wedges, and frees the one video slot", async () => {
		const { chmod, writeFile } = await import("node:fs/promises");
		const dir = await mkdtemp(join(tmpdir(), "video-hanging-ffmpeg-"));
		const script = join(dir, "ffmpeg");
		await writeFile(script, "#!/bin/sh\nexec sleep 60\n");
		await chmod(script, 0o755);
		const before = process.env.PATH ?? "";
		process.env.PATH = `${dir}:${before}`;
		setMediaTimeoutMsForTests(200);
		try {
			await startLtx();
			const takeId = await queueTake();
			const started = Date.now();
			await drainVideoTakes();
			const take = await readTake(takeId);
			expect(take.status).toBe("failed");
			expect(take.errorCode).toBe("video_media_failed");
			expect(Date.now() - started).toBeLessThan(10_000);
			expect(await storedClips()).toHaveLength(0);
			expect(clipFilesAnyOnDisk()).toEqual([]);
		} finally {
			process.env.PATH = before;
			setMediaTimeoutMsForTests(120_000);
			await rm(dir, { recursive: true, force: true });
		}

		// The slot is free: the next take renders normally on the same server.
		const next = await queueTake();
		await drainVideoTakes();
		const nextTake = await readTake(next);
		expect(nextTake.status, nextTake.errorCode ?? "").toBe("succeeded");
	});
});

describe("the item a take was asked to append to", () => {
	async function seedItem(): Promise<string> {
		const { createArtifact } = await import("$lib/server/services/artifacts");
		const created = await createArtifact({
			userId,
			conversationId,
			kind: "video",
			title: "An older clip",
			body: serializeVideoVersionBody({
				v: 1,
				fileId: "older-file",
				posterFileId: "older-file",
				width: 64,
				height: 64,
				durationMs: 5000,
				sourceFileId: null,
			}),
			author: "alfy",
			versionSummary: "Alfy made the video",
		});
		if (!created.ok) throw new Error("could not seed the item");
		return created.artifact.id;
	}

	async function queueAnother(artifactId: string): Promise<string> {
		const stillId = await storeStill();
		const { enqueueVideoTake } = await import("./video-job");
		const { takeId } = await enqueueVideoTake({
			userId,
			conversationId,
			artifactId,
			toolCallId: "call-2",
			origin: "another",
			retryOf: null,
			request: request({ sourceFileId: stillId, artifactId }),
			seed: 2002,
		});
		return takeId;
	}

	it("fails video_item_deleted and leaves no clip when the item is deleted mid-take", async () => {
		await startLtx();
		const artifactId = await seedItem();
		const takeId = await queueAnother(artifactId);
		// The person deletes the item while the take is queued/rendering.
		const { deleteArtifact } = await import("$lib/server/services/artifacts");
		await deleteArtifact({ userId, artifactId });
		await drainVideoTakes();
		const take = await readTake(takeId);
		expect(take.status).toBe("failed");
		expect(take.errorCode).toBe("video_item_deleted");
		await expect(storedClips()).resolves.toHaveLength(0);
		expect(clipFilesAnyOnDisk()).toEqual([]);
	});

	it("appends to the item it made when a worker is lost before the settle", async () => {
		await startLtx();
		const takeId = await queueTake();
		await drainVideoTakes();
		const first = await readTake(takeId);
		expect(first.status).toBe("succeeded");
		const artifactId = first.createdArtifactId;
		expect(artifactId).toBeTruthy();
		if (!artifactId) throw new Error("the take recorded no item");

		// The worker died before settling: the take is claimable again with the
		// item id it already recorded.
		const { db } = await import("$lib/server/db");
		db.update(schema.videoJobs)
			.set({
				status: "queued",
				checkpoint: null,
				resultFileId: null,
				completedAt: null,
				errorCode: null,
				errorMessage: null,
				currentAttemptId: null,
				startedAt: null,
				runAfter: null,
			})
			.where(eq(schema.videoJobs.id, takeId))
			.run();
		await drainVideoTakes();

		const artifacts = db
			.select()
			.from(schema.artifacts)
			.where(eq(schema.artifacts.conversationId, conversationId))
			.all();
		expect(artifacts).toHaveLength(1);
		const versions = db
			.select()
			.from(schema.artifactVersions)
			.where(eq(schema.artifactVersions.artifactId, artifactId))
			.all();
		expect(versions).toHaveLength(2);
		expect((await readTake(takeId)).artifactId).toBe(artifactId);
	});

	it("takes the appended version back when the take is stopped after the store", async () => {
		await startLtx();
		const artifactId = await seedItem();
		const { db } = await import("$lib/server/db");
		const before = db
			.select()
			.from(schema.artifacts)
			.where(eq(schema.artifacts.id, artifactId))
			.get();
		const takeId = await queueAnother(artifactId);
		vi.doMock("$lib/server/services/artifacts", async (importOriginal) => {
			const actual =
				await importOriginal<typeof import("$lib/server/services/artifacts")>();
			return {
				...actual,
				updateArtifactBody: async (
					params: Parameters<typeof actual.updateArtifactBody>[0],
				) => {
					const written = await actual.updateArtifactBody(params);
					// The person's Stop lands in the store→settle window.
					const { cancelVideoTake } = await import("./video-job");
					await cancelVideoTake(userId, takeId, { interrupt: true });
					return written;
				},
			};
		});
		try {
			await drainVideoTakes();
		} finally {
			vi.doUnmock("$lib/server/services/artifacts");
		}
		const take = await readTake(takeId);
		expect(take.status).toBe("cancelled");
		await expect(storedClips()).resolves.toHaveLength(0);

		const item = db
			.select()
			.from(schema.artifacts)
			.where(eq(schema.artifacts.id, artifactId))
			.get();
		expect(item?.contentText).toBe(before?.contentText);
		const versions = db
			.select()
			.from(schema.artifactVersions)
			.where(eq(schema.artifactVersions.artifactId, artifactId))
			.all();
		expect(versions).toHaveLength(1);
	});
});

describe("a letterboxed still", () => {
	it("floors each first-pass half to a multiple of 32", async () => {
		const server = await startLtx();
		const stillId = await storeStill(2560, 720);
		const { enqueueVideoTake } = await import("./video-job");
		const { takeId } = await enqueueVideoTake({
			userId,
			conversationId,
			artifactId: null,
			toolCallId: "call-1",
			origin: "turn",
			retryOf: null,
			request: request({ sourceFileId: stillId }),
			seed: 1001,
		});
		await drainVideoTakes();
		expect((await readTake(takeId)).status).toBe("succeeded");
		// 1280 x 352 output; the template's half would be 176, whose latent
		// floors to 160 silently. The builder floors it explicitly.
		expect(
			nodeOfType(graphOf(promptRequests(server)[0]), "EmptyLTXVLatentVideo")
				.inputs,
		).toMatchObject({ width: 640, height: 160 });
	});
});

describe("the container's tags", () => {
	it("stores a clip without ComfyUI's prompt metadata", async () => {
		const tagged = await remuxWithMetadata(
			FAKE_VIDEO_BYTES,
			"comment",
			"the harbour at dusk, a slow tide",
		);
		await startLtx({ videoBytes: tagged });
		const takeId = await queueTake();
		await drainVideoTakes();
		expect((await readTake(takeId)).status).toBe("succeeded");
		const clip = (await storedClips())[0];
		if (!clip) throw new Error("No stored clip");
		const tags = JSON.stringify(await probeTags(await clipBytes(clip.id)));
		expect(tags).not.toContain("harbour");
	});
});

describe("H3 prewarming", () => {
	it.each(["none", "queued", "claimed"] as const)(
		"checks for a waiting H3 take (%s) during finishing",
		async (waiting) => {
			const ltx = await startLtx({
				stepDelayMs: 100,
				progressPlan: [
					{ value: 1, max: 121, node: "30" },
					{ value: 1, max: 121, node: "33" },
					{ value: 2, max: 121, node: "33" },
				],
			});
			if (waiting !== "none") {
				const cardId = "h3-waiting";
				fixture.seedCard({ id: cardId, userId, conversationId });
				const { enqueueTake } = await import("../image-job");
				const { takeId } = await enqueueTake({
					userId,
					conversationId,
					cardId,
					toolCallId: null,
					origin: "turn",
					retryOf: null,
					seed: 1,
					heldUntil: null,
					request: {
						v: 1,
						model: "h3",
						mode: "generate",
						prompt: "a quiet room",
						inputs: [],
						baseFromUpload: false,
						canvas: { width: 256, height: 192 },
						transparent: false,
						avoidSeeds: [],
						anchor: null,
						marks: null,
						title: "A quiet room",
						summary: null,
					},
				});
				if (waiting === "claimed") {
					const { db } = await import("$lib/server/db");
					const { imageJobs } = await import("$lib/server/db/schema");
					db.update(imageJobs)
						.set({
							status: "running",
							phase: "submitted",
							phaseAt: Date.now() + 60_000,
						})
						.where(eq(imageJobs.id, takeId))
						.run();
				}
			}
			const takeId = await queueTake();
			await drainVideoTakes();
			expect((await readTake(takeId)).status).toBe("succeeded");
			const warm = ltx.requests.filter(({ path }) =>
				path.endsWith("/prewarm-h3"),
			);
			expect(warm).toHaveLength(waiting === "none" ? 0 : 1);
		},
	);
});

describe("the estimate", () => {
	it("starts when ComfyUI starts the prompt, from the plan of a cold take", async () => {
		await startLtx({ startDelayMs: 500, stepDelayMs: 20, steps: 4 });
		const takeId = await queueTake();
		const samples = await recordEta(takeId, drainVideoTakes);
		expect(samples.length).toBeGreaterThanOrEqual(1);
		// Written with the "starting" stamp: the whole plan of a cold 5 s clip is
		// ahead of it. The constants are the measured render now (~56 s at 121
		// frames with the sharpen and the x2 upscale), not the old 41 s.
		const first = samples[0];
		expect(first?.phase).toBe("starting");
		const ahead = ((first?.etaAt ?? 0) - (first?.phaseAt ?? 0)) / 1000;
		expect(ahead).toBeGreaterThan(60);
		expect(ahead).toBeLessThan(72);
		// The take is done: the row no longer claims a time.
		expect((await readTake(takeId)).etaAt).toBeNull();
	}, 20_000);

	it.each([5, 10] as const)(
		"only ever moves earlier across a %i s take, even at a node reset",
		async (durationSeconds) => {
			await startLtx({
				startDelayMs: 50,
				stepDelayMs: durationSeconds === 5 ? 250 : 150,
				// Two nodes: the first ends at 8/8, the second starts at 1/4, so
				// ComfyUI's own max drops mid-take.
				progressPlan: [
					{ value: 1, max: 8 },
					{ value: 2, max: 8 },
					{ value: 3, max: 8 },
					{ value: 4, max: 8 },
					{ value: 1, max: 4 },
					{ value: 2, max: 4 },
					{ value: 3, max: 4 },
					{ value: 4, max: 4 },
				],
			});
			const takeId = await queueTake({ durationSeconds });
			const samples = await recordEta(takeId, drainVideoTakes);
			expect(samples.length).toBeGreaterThanOrEqual(2);
			for (let index = 1; index < samples.length; index += 1) {
				const previous = samples[index - 1];
				const current = samples[index];
				expect(
					current?.etaAt,
					`the finish time moved later at sample ${index}: ${samples.map((sample) => sample.etaAt).join(", ")}`,
				).toBeLessThanOrEqual(previous?.etaAt ?? 0);
			}
			// The fake is far faster than the plan: the finish time came down.
			expect(samples.at(-1)?.etaAt).toBeLessThan(samples[0]?.etaAt ?? 0);
		},
		30_000,
	);
});
