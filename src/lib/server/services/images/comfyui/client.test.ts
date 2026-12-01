// @vitest-environment node
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	type ComfyEvent,
	type ComfyGraph,
	type ComfyUiClient,
	ComfyUiError,
	createComfyUiClient,
} from "./client";
import { createFakeComfyUi, type FakeComfyUi } from "./testing/fake-comfyui";

const graph: ComfyGraph = {
	"3": { class_type: "KSampler", inputs: { seed: 7 } },
	"5": {
		class_type: "EmptyLatentImage",
		inputs: { width: 64, height: 48, batch_size: 1 },
	},
};

let fake: FakeComfyUi;
const clients: ComfyUiClient[] = [];

function makeClient(
	extra: Partial<Parameters<typeof createComfyUiClient>[0]> = {},
): ComfyUiClient {
	const client = createComfyUiClient({
		baseUrl: fake.baseUrl,
		pollMs: 20,
		...extra,
	});
	clients.push(client);
	return client;
}

function follow(client: ComfyUiClient, promptId: string, deadlineMs = 5000) {
	const events: ComfyEvent[] = [];
	const result = client.follow(promptId, {
		signal: new AbortController().signal,
		deadlineMs,
		onEvent: (event) => events.push(event),
	});
	return { events, result };
}

async function waitFor(check: () => boolean, ms = 3000) {
	const end = Date.now() + ms;
	while (!check()) {
		if (Date.now() > end) throw new Error("waitFor timed out");
		await new Promise((r) => setTimeout(r, 10));
	}
}

beforeEach(async () => {
	fake = await createFakeComfyUi();
});

afterEach(async () => {
	for (const client of clients.splice(0)) client.close();
	await fake.close();
});

describe("ComfyUI client against the fake", () => {
	it("detects an optional node and tolerates older ComfyUI servers", async () => {
		const client = makeClient({
			fetchImpl: async (url) =>
				new URL(String(url)).pathname === "/object_info/AlfyLtxFinish"
					? Response.json({ AlfyLtxFinish: { output_node: true } })
					: Response.json({}, { status: 404 }),
		});
		await expect(client.supportsNode?.("AlfyLtxFinish")).resolves.toBe(true);
		await expect(client.supportsNode?.("MissingNode")).resolves.toBe(false);
	});

	it("uploads a picture and gets its name back", async () => {
		const client = makeClient();
		const bytes = new Uint8Array([1, 2, 3, 4]);
		const ref = await client.uploadImage(bytes, "photo.png");
		expect(ref).toEqual({
			filename: "photo.png",
			subfolder: "",
			type: "input",
		});
		expect(Array.from(fake.uploads.get("photo.png") ?? [])).toEqual([
			1, 2, 3, 4,
		]);
		const request = fake.requests.find((r) => r.path === "/upload/image");
		expect(request?.fields).toMatchObject({ type: "input", overwrite: "true" });
	});

	it("follows a prompt to its picture", async () => {
		const client = makeClient();
		const { promptId } = await client.submit(graph);
		const { events, result } = follow(client, promptId);
		const images = await result;
		expect(events.map((e) => e.type)).toEqual([
			"queued",
			"started",
			"progress",
			"progress",
			"progress",
			"progress",
			"done",
		]);
		expect(events[0]).toEqual({ type: "queued", ahead: 0 });
		expect(events.filter((e) => e.type === "progress")).toEqual(
			[1, 2, 3, 4].map((value) => ({ type: "progress", value, max: 4 })),
		);
		expect(images).toHaveLength(1);
		const bytes = await client.fetchImage(images[0]);
		expect(Array.from(bytes.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
		const meta = await sharp(bytes).metadata();
		expect([meta.width, meta.height]).toEqual([64, 48]);
	});

	it("says how many are ahead", async () => {
		fake.holdQueue(true);
		const client = makeClient();
		await client.submit(graph);
		const b = await client.submit(graph);
		const { events, result } = follow(client, b.promptId);
		await waitFor(() => events.length > 0);
		expect(events[0]).toEqual({ type: "queued", ahead: 1 });
		expect(await client.queueSize()).toBe(2);
		fake.holdQueue(false);
		await result;
	});

	it("deletes a prompt still waiting", async () => {
		fake.holdQueue(true);
		const client = makeClient();
		const { promptId } = await client.submit(graph);
		expect(await client.cancel(promptId, { interrupt: false })).toBe("deleted");
		const queue = await (await fetch(`${fake.baseUrl}/queue`)).json();
		expect(JSON.stringify(queue)).not.toContain(promptId);
		expect(await client.cancel(promptId, { interrupt: true })).toBe(
			"not_found",
		);
	});

	it("interrupts only its own running prompt", async () => {
		fake.setOptions({ stepDelayMs: 200 });
		const other = makeClient();
		const ours = makeClient();
		await other.submit(graph);
		await waitFor(() => [...fake.prompts.values()].includes("running"));
		const mine = await ours.submit(graph);
		expect(await ours.cancel(mine.promptId, { interrupt: true })).toBe(
			"deleted",
		);
		expect(fake.requests.some((r) => r.path === "/interrupt")).toBe(false);

		// ours running: interrupt false leaves it, interrupt true interrupts
		const second = await ours.submit(graph);
		await waitFor(() => fake.prompts.get(second.promptId) === "running");
		expect(await ours.cancel(second.promptId, { interrupt: false })).toBe(
			"running",
		);
		expect(fake.requests.some((r) => r.path === "/interrupt")).toBe(false);
		expect(await ours.cancel(second.promptId, { interrupt: true })).toBe(
			"interrupted",
		);
		expect(fake.requests.filter((r) => r.path === "/interrupt")).toHaveLength(
			1,
		);
	});

	it("fails fast when the server is down", async () => {
		const dead = await createFakeComfyUi();
		const baseUrl = dead.baseUrl;
		await dead.close();
		const client = createComfyUiClient({ baseUrl });
		clients.push(client);
		const started = Date.now();
		await expect(client.submit(graph)).rejects.toMatchObject({
			code: "unreachable",
		});
		expect(Date.now() - started).toBeLessThan(2000);
	});

	it("reports a graph the server refused", async () => {
		fake.setOptions({ fail: "reject" });
		const client = makeClient();
		const error = await client.submit(graph).catch((e) => e);
		expect(error).toBeInstanceOf(ComfyUiError);
		expect(error.code).toBe("rejected");
		expect(error.detail).toEqual({
			"3": { errors: [{ type: "fake_rejection" }] },
		});
	});

	it("reports a render that failed", async () => {
		fake.setOptions({ fail: "execution" });
		const client = makeClient();
		const { promptId } = await client.submit(graph);
		await expect(follow(client, promptId).result).rejects.toMatchObject({
			code: "execution_failed",
		});
	});

	it("gives up at its deadline", async () => {
		fake.setOptions({ stepDelayMs: 1000 });
		const client = makeClient();
		const { promptId } = await client.submit(graph);
		await expect(follow(client, promptId, 200).result).rejects.toMatchObject({
			code: "timeout",
		});
	});

	it("still finishes without the socket", async () => {
		const Broken = class {
			constructor() {
				throw new Error("no sockets here");
			}
		} as unknown as typeof WebSocket;
		const client = makeClient({ webSocketImpl: Broken });
		const { promptId } = await client.submit(graph);
		const { events, result } = follow(client, promptId);
		expect(await result).toHaveLength(1);
		expect(events.some((e) => e.type === "progress")).toBe(false);
		expect(events.at(-1)?.type).toBe("done");
	});

	it("loses a prompt the server forgot", async () => {
		fake.holdQueue(true);
		const client = makeClient();
		const { promptId } = await client.submit(graph);
		fake.restart();
		await expect(follow(client, promptId).result).rejects.toMatchObject({
			code: "missing_result",
		});
	});

	it("keeps uploads across a restart and renders the input with a mark", async () => {
		const client = makeClient();
		const photo = await sharp({
			create: { width: 50, height: 50, channels: 3, background: "#ffffff" },
		})
			.png()
			.toBuffer();
		const ref = await client.uploadImage(photo, "in.png");
		fake.restart();
		expect(fake.uploads.has("in.png")).toBe(true);
		const { promptId } = await client.submit({
			"1": { class_type: "LoadImage", inputs: { image: ref.filename } },
			"3": { class_type: "KSampler", inputs: { seed: 1 } },
		});
		const [out] = await follow(client, promptId).result;
		const { data, info } = await sharp(await client.fetchImage(out))
			.raw()
			.toBuffer({ resolveWithObject: true });
		const center =
			(info.height / 2) * info.width * info.channels +
			(info.width / 2) * info.channels;
		expect(data[center]).not.toBe(255);
		expect(data[0]).toBe(255);
	});
});

describe("ending the poll pause", () => {
	const POLL_MS = 2000;

	it("ends it when the socket reports completion, instead of sitting out the interval", async () => {
		const quick = await createFakeComfyUi({ steps: 2, stepDelayMs: 30 });
		try {
			const client = createComfyUiClient({
				baseUrl: quick.baseUrl,
				pollMs: POLL_MS,
			});
			clients.push(client);
			const { promptId } = await client.submit(graph);
			const started = Date.now();
			const { events } = follow(client, promptId, 10_000);
			await waitFor(() => events.some((e) => e.type === "done"), 1500);
			expect(Date.now() - started).toBeLessThan(POLL_MS / 2);
		} finally {
			await quick.close();
		}
	});

	it("still finishes at the poll interval when there is no socket", async () => {
		const quick = await createFakeComfyUi({ steps: 2, stepDelayMs: 10 });
		try {
			const NoSocket = class {
				constructor() {
					throw new Error("no sockets here");
				}
			} as unknown as typeof WebSocket;
			const pollMs = 150;
			const client = createComfyUiClient({
				baseUrl: quick.baseUrl,
				pollMs,
				webSocketImpl: NoSocket,
			});
			clients.push(client);
			const { promptId } = await client.submit(graph);
			const started = Date.now();
			const { events, result } = follow(client, promptId, 10_000);
			await result;
			expect(events.at(-1)?.type).toBe("done");
			expect(Date.now() - started).toBeGreaterThanOrEqual(pollMs - 20);
		} finally {
			await quick.close();
		}
	});
});

describe("video outputs", () => {
	const videoGraph: ComfyGraph = {
		"32": {
			class_type: "CreateVideo",
			inputs: { images: ["30", 0], fps: 24 },
		},
		"33": {
			class_type: "SaveVideo",
			inputs: { video: ["32", 0], format: "mp4" },
		},
	};

	it("reads SaveVideo's mp4 from the images key ComfyUI actually writes", async () => {
		const client = makeClient();
		const { promptId } = await client.submit(videoGraph);
		const refs = await client.followVideo(promptId, {
			signal: new AbortController().signal,
			deadlineMs: 5000,
			onEvent: () => undefined,
		});
		expect(refs).toHaveLength(1);
		const ref = refs[0];
		if (!ref) throw new Error("The fake stored no clip");
		expect(ref.filename.endsWith(".mp4")).toBe(true);
		const bytes = await client.fetchImage(ref);
		// The real mp4 the fake serves: an ISO-BMFF ftyp box at offset 4.
		expect(Array.from(bytes.slice(4, 8))).toEqual([0x66, 0x74, 0x79, 0x70]);
	});

	it("reads the clip where ComfyUI's SaveVideo puts it, and fetches it from that subfolder only", async () => {
		// ComfyUI's SaveVideo (`comfy_extras/nodes_video.py`) saves under its
		// `filename_prefix`: `video/alfyai` is the subfolder `video` and a counted
		// name, and the UI output marks the list as animated beside it
		// (`PreviewVideo.as_dict()`), not inside each entry.
		const client = makeClient();
		const { promptId } = await client.submit({
			...videoGraph,
			"33": {
				class_type: "SaveVideo",
				inputs: {
					video: ["32", 0],
					filename_prefix: "video/alfyai",
					format: "mp4",
				},
			},
		});
		const refs = await client.followVideo(promptId, {
			signal: new AbortController().signal,
			deadlineMs: 5000,
			onEvent: () => undefined,
		});
		const ref = refs[0];
		if (!ref) throw new Error("The fake stored no clip");
		expect(ref).toEqual({
			filename: expect.stringMatching(/^alfyai_\d{5}_\.mp4$/),
			subfolder: "video",
			type: "output",
		});
		expect((await client.fetchImage(ref)).length).toBeGreaterThan(0);
		// A client that dropped the subfolder would find nothing there.
		await expect(
			client.fetchImage({ ...ref, subfolder: "" }),
		).rejects.toBeTruthy();
	});

	it("reads videos and gifs keys too", async () => {
		for (const key of ["videos", "gifs"] as const) {
			fake.setOptions({ videoOutputKey: key });
			const client = makeClient();
			const { promptId } = await client.submit(videoGraph);
			const refs = await client.followVideo(promptId, {
				signal: new AbortController().signal,
				deadlineMs: 5000,
				onEvent: () => undefined,
			});
			expect(refs, key).toHaveLength(1);
			expect(refs[0]?.filename, key).toMatch(/^ComfyUI_\d{5}_\.mp4$/);
		}
	});

	it("follow still answers pictures only, and followVideo answers clips only", async () => {
		const client = makeClient();
		const { promptId } = await client.submit(videoGraph);
		await expect(
			client.follow(promptId, {
				signal: new AbortController().signal,
				deadlineMs: 5000,
				onEvent: () => undefined,
			}),
		).rejects.toMatchObject({ code: "missing_result" });
	});

	it("keeps an image graph's picture on the picture path", async () => {
		const client = makeClient();
		const { promptId } = await client.submit(graph);
		const { events, result } = follow(client, promptId, 5000);
		const images = await result;
		expect(images).toHaveLength(1);
		expect(images[0]?.filename.endsWith(".png")).toBe(true);
		const done = events.at(-1);
		expect(done?.type).toBe("done");
		if (done?.type === "done") {
			expect(done.videos).toEqual([]);
		}
	});
});
