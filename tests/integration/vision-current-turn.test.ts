// The pictures of the current message, end to end: real attachments in the
// test database, the app's own context assembly and plain model run, and a
// capturing fake provider that records the request body a model would get.
//
// Pixels go to a model the admin marked "Can see images" and to no other, only
// in the turn that attached them, prepared (upright, flat, at most 1600 px, a
// JPEG) and never the stored original. A model that cannot see is told so in
// one line and works from the extracted text.
import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";

vi.hoisted(() => {
	process.env.MODEL_1_BASEURL = "http://127.0.0.1:8131/v1";
	process.env.MODEL_1_NAME = "fake-model-1";
	process.env.MODEL_1_API_KEY = "k1";
	process.env.MODEL_1_SYSTEM_PROMPT = "alfyai-nemotron";
	process.env.MODEL_2_BASEURL = "http://127.0.0.1:8132/v1";
	process.env.MODEL_2_NAME = "fake-model-2";
	process.env.MODEL_2_API_KEY = "k2";
});

import { createModelCapabilitySet } from "../../src/lib/model-capabilities";
import { getConfig } from "../../src/lib/server/config-store";
import { db } from "../../src/lib/server/db";
import { imageDescriptions, users } from "../../src/lib/server/db/schema";
import { createArtifact as createItem } from "../../src/lib/server/services/artifacts";
import { buildConstructedContext } from "../../src/lib/server/services/chat-turn/context-selection";
import { buildBaselineDepthMetadata } from "../../src/lib/server/services/chat-turn/depth-metadata";
import { runPlainNormalChatSendModel } from "../../src/lib/server/services/chat-turn/plain-normal-chat-model-run";
import { createConversation } from "../../src/lib/server/services/conversations";
import {
	attachImageFilesToArtifact,
	deleteImageFilesForConversation,
	storeImageFile,
} from "../../src/lib/server/services/images/files";
import { attachArtifactsToMessage } from "../../src/lib/server/services/knowledge/store/attachments";
import { createArtifact } from "../../src/lib/server/services/knowledge/store/core";
import type { Artifact } from "../../src/lib/server/services/knowledge/types";
import { createMessage } from "../../src/lib/server/services/messages";
import { IMAGE_DESCRIPTION_PROMPT } from "../../src/lib/server/services/vision/describe";
import { getImageDescriptions } from "../../src/lib/server/services/vision/descriptions-store";
import { CANNOT_SEE_IMAGES_GUIDANCE } from "../../src/lib/server/services/vision/turn-images";
import {
	type ImageMarksRequest,
	type PictureRef,
	serializeImageVersionBody,
} from "../../src/lib/shared/artifacts/image-body";
import {
	capture,
	captures,
	installFakeProvider,
	lastMessageText,
	removeFakeProvider,
} from "./language-capture";

type ChatBody = {
	messages: Array<{ role: string; content: unknown }>;
};
type Part = { type: string; text?: string; image_url?: { url: string } };

const SEEING = createModelCapabilitySet({
	imageMessageParts: {
		state: "manual_override",
		supported: true,
		source: "manual_override",
	},
});

let userId: string;
let email: string;
let directory: string;
let counter = 0;

beforeAll(async () => {
	installFakeProvider();
	directory = await mkdtemp(join(tmpdir(), "alfyai-vision-turn-"));
	userId = randomUUID();
	email = `vision-${randomUUID().slice(0, 6)}@example.com`;
	await db.insert(users).values({
		id: userId,
		email,
		passwordHash: "not-a-real-hash",
		name: "Alex Morgan",
		role: "user",
	});
});

afterAll(async () => {
	removeFakeProvider();
	await rm(directory, { recursive: true, force: true });
});

// The model run logs each step it finishes to the console; a test that wants to
// see what was logged reads this spy, and the output stays clean.
let warn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
	warn.mockRestore();
});

async function newConversation(): Promise<string> {
	return (await createConversation(userId, "Pictures")).id;
}

async function photoBytes(width = 800, height = 600): Promise<Buffer> {
	return sharp({
		create: { width, height, channels: 3, background: "#3366cc" },
	})
		.png()
		.toBuffer();
}

/** A stored upload: the path is relative to the working directory, as in the app. */
async function storeFile(name: string, bytes: Uint8Array): Promise<string> {
	counter += 1;
	const absolute = join(directory, `${counter}-${name}`);
	await writeFile(absolute, bytes);
	return relative(process.cwd(), absolute);
}

/** An image attachment whose text has been extracted, so it is ready to send. */
async function readyImage(
	conversationId: string,
	name: string,
	options: { bytes?: Uint8Array; mimeType?: string } = {},
): Promise<Artifact> {
	const bytes = options.bytes ?? (await photoBytes());
	return createArtifact({
		userId,
		conversationId,
		type: "normalized_document",
		name,
		mimeType: options.mimeType ?? "image/png",
		extension: name.split(".").pop() ?? null,
		sizeBytes: bytes.byteLength,
		storagePath: await storeFile(name, bytes),
		contentText: `Text read from ${name}: the receipt total is 42 euros.`,
	});
}

/**
 * An uploaded image whose text has NOT been prepared: a source file with no
 * normalized document behind it, which is what a photo the reader found
 * nothing in (or has not reached yet) looks like to the send gate.
 */
async function textFreeImage(
	conversationId: string,
	name: string,
	options: { bytes?: Uint8Array; mimeType?: string; stored?: boolean } = {},
): Promise<Artifact> {
	const bytes = options.bytes ?? (await photoBytes());
	return createArtifact({
		userId,
		conversationId,
		type: "source_document",
		name,
		mimeType: options.mimeType ?? "image/png",
		extension: name.split(".").pop() ?? null,
		sizeBytes: bytes.byteLength,
		storagePath: options.stored === false ? null : await storeFile(name, bytes),
	});
}

function provider(canSee: boolean) {
	return {
		id: "fake",
		modelId: "model1" as const,
		name: "fake",
		displayName: "Fake Model",
		baseUrl: "http://127.0.0.1:8131/v1",
		modelName: "fake-model-1",
		apiKey: "k1",
		...(canSee ? { capabilities: SEEING } : {}),
	};
}

/** One plain chat turn; the request the model got. */
async function ask(params: {
	conversationId: string;
	message: string;
	attachments?: Artifact[];
	canSee: boolean;
	pictureRefs?: PictureRef[];
	imageMarks?: ImageMarksRequest | null;
	activeDocumentArtifactId?: string;
	/** The seeing model's cap on one make_image call is the admin's; not set here. */
}): Promise<ChatBody> {
	const requests = await capture("vision turn", () =>
		runPlainNormalChatSendModel({
			userId,
			runtimeConfig: getConfig(),
			message: params.message,
			conversationId: params.conversationId,
			modelId: "model1",
			user: { id: userId, displayName: "Alex Morgan", email },
			attachmentIds: params.attachments?.map((artifact) => artifact.id),
			pictureRefs: params.pictureRefs,
			imageMarks: params.imageMarks,
			activeDocumentArtifactId: params.activeDocumentArtifactId,
			depthMetadata: buildBaselineDepthMetadata({ reasoningDepth: "thorough" }),
			enabledConnectionCapabilities: [],
			overrideProvider: provider(params.canSee),
		}),
	);
	const chat = requests.find((request) =>
		lastMessageText(request.body, "user").includes("## Turn Guidance"),
	);
	if (!chat) throw new Error("the model was never asked");
	return chat.body as ChatBody;
}

function lastUser(body: ChatBody): { content: unknown } {
	const user = body.messages
		.filter((message) => message.role === "user")
		.at(-1);
	if (!user) throw new Error("no user message");
	return user;
}

/** What the person's last message says, text parts only. */
function userText(body: ChatBody): string {
	return lastMessageText(body as unknown as Record<string, unknown>, "user");
}

function imageUrls(body: ChatBody): string[] {
	const content = lastUser(body).content;
	if (!Array.isArray(content)) return [];
	return (content as Part[]).flatMap((part) =>
		part.type === "image_url" && part.image_url ? [part.image_url.url] : [],
	);
}

/**
 * Requests the fake provider has had that ask for this picture to be described,
 * told apart by the prepared picture itself (the same bytes ride the turn that
 * sent it and the request that describes it). Other tests' pictures are
 * described in the background too, so a count of all of them would not do.
 */
function descriptionRequestsFor(pictureUrl: string): number {
	return captures.filter(
		(request) =>
			lastMessageText(request.body, "user").includes(
				IMAGE_DESCRIPTION_PROMPT,
			) && JSON.stringify(request.body).includes(pictureUrl),
	).length;
}

async function decode(url: string) {
	return sharp(Buffer.from(url.split(",")[1] ?? "", "base64")).metadata();
}

/** An Image item whose newest version points at a stored picture file. */
async function imageItem(conversationId: string, title: string) {
	const file = await storeImageFile({
		userId,
		conversationId,
		role: "take",
		png: new Uint8Array(await photoBytes(640, 480)),
	});
	const created = await createItem({
		userId,
		conversationId,
		kind: "image",
		title,
		body: serializeImageVersionBody({
			v: 1,
			fileId: file.id,
			width: file.width,
			height: file.height,
			hasAlpha: false,
			baseFileId: null,
			sources: [],
			marks: null,
			prompt: null,
			takeId: null,
			seed: null,
			anchorFileId: null,
			chainSinceAnchor: 0,
		}),
		author: "alfy",
		versionSummary: "Alfy made the picture",
	});
	if (!created.ok) throw new Error("item not created");
	await attachImageFilesToArtifact([file.id], created.artifact.id);
	return { file, artifactId: created.artifact.id };
}

describe("the open picture, pictures attached from cards and the person's marks", () => {
	const labelsOf = (body: ChatBody) => {
		const content = lastUser(body).content as Part[];
		return content.flatMap((part, index) =>
			part.type === "text" && part.text?.startsWith("Picture ")
				? [[part.text, content[index + 1]?.type]]
				: [],
		);
	};

	it("numbers every picture once, in one list: the attached card picture first, the uploads after it, then the open picture and the marked copy", async () => {
		const conversationId = await newConversation();
		try {
			const card = await imageItem(conversationId, "Rug");
			const open = await imageItem(conversationId, "Cosy living room");
			const attachments = [
				await readyImage(conversationId, "a.png"),
				await readyImage(conversationId, "b.png"),
			];

			const body = await ask({
				conversationId,
				message: "Make the sofa in the open picture match the rug",
				attachments,
				canSee: true,
				pictureRefs: [{ imageFileId: card.file.id, number: 1 }],
				activeDocumentArtifactId: open.artifactId,
				imageMarks: {
					imageFileId: open.file.id,
					marks: [{ letter: "A", x: 0.1, y: 0.1, w: 0.3, h: 0.3 }],
				},
			});

			expect(labelsOf(body)).toEqual([
				["Picture 1: Rug", "image_url"],
				["Picture 2: a.png", "image_url"],
				["Picture 3: b.png", "image_url"],
				["Picture 4: Cosy living room (open in the panel)", "image_url"],
				[
					"Picture 5: Picture 4 with the user's marks: A = red box",
					"image_url",
				],
			]);
			expect(imageUrls(body)).toHaveLength(5);
		} finally {
			await deleteImageFilesForConversation(conversationId);
		}
	});

	it("sends an attached card picture even when it is all the message has: a short message with nothing else is still a picture turn", async () => {
		const conversationId = await newConversation();
		try {
			const card = await imageItem(conversationId, "Rug");

			const body = await ask({
				conversationId,
				message: "ok",
				canSee: true,
				pictureRefs: [{ imageFileId: card.file.id, number: 1 }],
			});

			expect(labelsOf(body)).toEqual([["Picture 1: Rug", "image_url"]]);
		} finally {
			await deleteImageFilesForConversation(conversationId);
		}
	});

	it("refuses to fetch a card picture the person does not own: it is left out and never sent", async () => {
		const conversationId = await newConversation();
		const otherUser = randomUUID();
		await db.insert(users).values({
			id: otherUser,
			email: `other-${randomUUID().slice(0, 6)}@example.com`,
			passwordHash: "not-a-real-hash",
			name: "Other",
			role: "user",
		});
		const otherConversation = (await createConversation(otherUser, "Theirs"))
			.id;
		try {
			const theirs = await storeImageFile({
				userId: otherUser,
				conversationId: otherConversation,
				role: "take",
				png: new Uint8Array(await photoBytes(320, 240)),
			});

			const body = await ask({
				conversationId,
				message: "Describe the attached picture please",
				canSee: true,
				pictureRefs: [{ imageFileId: theirs.id, number: 1 }],
			});

			expect(imageUrls(body)).toHaveLength(0);
			expect(userText(body)).not.toContain("Picture 1");
		} finally {
			await deleteImageFilesForConversation(otherConversation);
		}
	});

	it("sends a picture once and numbers it once when it is attached and also open, and when the same upload comes twice", async () => {
		const conversationId = await newConversation();
		try {
			const open = await imageItem(conversationId, "Cosy living room");
			const upload = await readyImage(conversationId, "a.png");

			const body = await ask({
				conversationId,
				message: "Use this",
				attachments: [upload, upload],
				canSee: true,
				pictureRefs: [{ imageFileId: open.file.id, number: 1 }],
				activeDocumentArtifactId: open.artifactId,
			});

			expect(labelsOf(body)).toEqual([
				["Picture 1: Cosy living room (open in the panel)", "image_url"],
				["Picture 2: a.png", "image_url"],
			]);
			expect(imageUrls(body)).toHaveLength(2);
		} finally {
			await deleteImageFilesForConversation(conversationId);
		}
	});

	it("shows at most eight as pixels, however many the message holds, and names the rest; a card picture is never described into image_descriptions", async () => {
		const conversationId = await newConversation();
		try {
			const card = await imageItem(conversationId, "Rug");
			const uploads = await Promise.all(
				Array.from({ length: 8 }, (_, index) =>
					readyImage(conversationId, `u${index + 1}.png`),
				),
			);

			const body = await ask({
				conversationId,
				message: "Look at all of them",
				attachments: uploads,
				canSee: true,
				pictureRefs: [{ imageFileId: card.file.id, number: 1 }],
			});

			expect(imageUrls(body)).toHaveLength(8);
			expect(userText(body)).toContain(
				"Not sent as pictures because of the limit: Picture 9: u8.png.",
			);
			await new Promise((resolve) => setTimeout(resolve, 100));
			const described = await getImageDescriptions(
				userId,
				uploads.map((upload) => upload.id),
			);
			// Only uploaded artifacts can ever have a row; the card picture has no
			// artifact of its own to key one on.
			expect(
				[...described.keys()].every((id) => uploads.some((u) => u.id === id)),
			).toBe(true);
		} finally {
			await deleteImageFilesForConversation(conversationId);
		}
	});

	it("tells a model that cannot see each picture by number, and sends it no picture", async () => {
		const conversationId = await newConversation();
		try {
			const open = await imageItem(conversationId, "Cosy living room");
			const upload = await readyImage(conversationId, "rug.jpg", {
				mimeType: "image/jpeg",
			});

			const body = await ask({
				conversationId,
				message: "Make it warmer",
				attachments: [upload],
				canSee: false,
				activeDocumentArtifactId: open.artifactId,
			});

			expect(imageUrls(body)).toHaveLength(0);
			const text = userText(body);
			expect(text).toContain(CANNOT_SEE_IMAGES_GUIDANCE);
			expect(text).toContain(
				"Pictures in this message: Picture 1: rug.jpg; Picture 2: Cosy living room (open in the panel).",
			);
		} finally {
			await deleteImageFilesForConversation(conversationId);
		}
	});
});

describe("a model that can see", () => {
	it("is sent the pictures of the message, prepared, beside the text it was sent before", async () => {
		const conversationId = await newConversation();
		const attachments = [
			await readyImage(conversationId, "receipt.png"),
			await readyImage(conversationId, "screenshot.png"),
		];

		const body = await ask({
			conversationId,
			message: "What do these two show?",
			attachments,
			canSee: true,
		});

		const content = lastUser(body).content as Part[];
		expect(content.map((part) => part.type)).toEqual([
			"text",
			"text",
			"image_url",
			"text",
			"image_url",
		]);
		const text = userText(body);
		expect(text).toContain("What do these two show?");
		// The extracted text travels with the pixels.
		expect(text).toContain("Text read from receipt.png");
		expect(text).toContain("Text read from screenshot.png");
		expect(text).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
		expect(text).not.toContain("were not sent as pictures");

		for (const url of imageUrls(body)) {
			expect(url).toMatch(/^data:image\/jpeg;base64,/);
			const meta = await decode(url);
			expect([meta.format, meta.width, meta.height]).toEqual([
				"jpeg",
				800,
				600,
			]);
		}
	});

	it("labels each picture with its number, right before it, in the order they were attached", async () => {
		const conversationId = await newConversation();
		const attachments = [
			await readyImage(conversationId, "b.png"),
			await readyImage(conversationId, "a.jpg", { mimeType: "image/jpeg" }),
		];

		const body = await ask({
			conversationId,
			message: "Compare them",
			attachments,
			canSee: true,
		});

		const content = lastUser(body).content as Part[];
		const labels = content.flatMap((part, index) =>
			part.type === "text" && part.text?.startsWith("Picture ")
				? [[part.text, content[index + 1]?.type]]
				: [],
		);
		expect(labels).toEqual([
			["Picture 1: b.png", "image_url"],
			["Picture 2: a.jpg", "image_url"],
		]);
	});

	it("is sent a photo shrunk to the budget, not the stored original", async () => {
		const conversationId = await newConversation();
		const big = await sharp({
			create: { width: 4032, height: 3024, channels: 3, background: "#888888" },
		})
			.jpeg()
			.toBuffer();

		const body = await ask({
			conversationId,
			message: "Where was this?",
			attachments: [
				await readyImage(conversationId, "holiday.jpg", {
					bytes: big,
					mimeType: "image/jpeg",
				}),
			],
			canSee: true,
		});

		const meta = await decode(imageUrls(body)[0] ?? "");
		expect([meta.width, meta.height]).toEqual([1600, 1200]);
	});

	it("names the pictures the limit left out when ten are attached", async () => {
		const conversationId = await newConversation();
		const attachments: Artifact[] = [];
		for (let index = 0; index < 10; index += 1) {
			attachments.push(
				await readyImage(conversationId, `photo-${index}.png`, {
					bytes: await photoBytes(64, 48),
				}),
			);
		}

		const body = await ask({
			conversationId,
			message: "Which of these is the sharpest?",
			attachments,
			canSee: true,
		});

		expect(imageUrls(body)).toHaveLength(8);
		expect(userText(body)).toContain(
			"Not sent as pictures because of the limit: Picture 9: photo-8.png; Picture 10: photo-9.png.",
		);
	});

	it("goes on without a picture it cannot read, and sends the others", async () => {
		const conversationId = await newConversation();
		const attachments = [
			await readyImage(conversationId, "broken.png", {
				bytes: Buffer.from("not a picture"),
			}),
			await readyImage(conversationId, "fine.png"),
		];

		const body = await ask({
			conversationId,
			message: "What is in these?",
			attachments,
			canSee: true,
		});

		expect(imageUrls(body)).toHaveLength(1);
		expect(warn).toHaveBeenCalledWith(
			"[ATTACHMENTS] Image not sent as a picture",
			expect.objectContaining({ reason: expect.any(String) }),
		);
		// The model is told which one it was not shown, and only that one.
		expect(userText(body)).toContain(
			"Picture 1: broken.png was attached, but it could not be shown to you.",
		);
		expect(userText(body)).not.toContain("fine.png was attached");
	});

	it("is sent no picture for a BMP, which cannot be decoded, and is not told it cannot see", async () => {
		const conversationId = await newConversation();

		const body = await ask({
			conversationId,
			message: "What does this say?",
			attachments: [
				await readyImage(conversationId, "scan.bmp", {
					bytes: Buffer.from("BM"),
					mimeType: "image/bmp",
				}),
			],
			canSee: true,
		});

		expect(imageUrls(body)).toEqual([]);
		expect(userText(body)).toContain("Text read from scan.bmp");
		expect(userText(body)).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
		// It was attached and it could not be shown: the model is told so, once.
		expect(userText(body)).toContain(
			"Picture 1: scan.bmp was attached, but it could not be shown to you.",
		);
	});

	// A model that can see needs no text to be shown a picture, so an image the
	// reader found nothing in (or has not read yet) no longer stops the turn.
	describe("a picture with no text prepared", () => {
		it("is sent the picture, with no attachment section, and is not told it cannot see", async () => {
			const conversationId = await newConversation();

			const body = await ask({
				conversationId,
				message: "What is in this photo?",
				attachments: [await textFreeImage(conversationId, "holiday.png")],
				canSee: true,
			});

			expect(imageUrls(body)).toHaveLength(1);
			const text = userText(body);
			expect(text).toContain("What is in this photo?");
			expect(text).not.toContain("## Current Attachments");
			expect(text).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
			expect(text).not.toContain("could not be shown to you");
		});

		it("is sent the pictures beside the text of the document attached with them", async () => {
			const conversationId = await newConversation();
			const document = await createArtifact({
				userId,
				conversationId,
				type: "normalized_document",
				name: "notes.txt",
				mimeType: "text/plain",
				extension: "txt",
				sizeBytes: 40,
				contentText: "Meeting notes: ship the report on Friday morning.",
			});

			const body = await ask({
				conversationId,
				message: "How do these fit together?",
				attachments: [
					await textFreeImage(conversationId, "whiteboard.png"),
					document,
				],
				canSee: true,
			});

			expect(imageUrls(body)).toHaveLength(1);
			expect(userText(body)).toContain("Meeting notes: ship the report");
		});

		it("is told which picture could not be shown when the file is gone", async () => {
			const conversationId = await newConversation();

			const body = await ask({
				conversationId,
				message: "And this one?",
				attachments: [
					await textFreeImage(conversationId, "lost.png", { stored: false }),
					await textFreeImage(conversationId, "kept.png"),
				],
				canSee: true,
			});

			expect(imageUrls(body)).toHaveLength(1);
			expect(userText(body)).toContain(
				"Picture 1: lost.png was attached, but it could not be shown to you.",
			);
			expect(userText(body)).not.toContain("kept.png was attached");
		});

		it("still stops the turn for a BMP with no text: the model can never be shown one", async () => {
			const conversationId = await newConversation();

			await expect(
				ask({
					conversationId,
					message: "What does this say?",
					attachments: [
						await textFreeImage(conversationId, "scan.bmp", {
							bytes: Buffer.from("BM"),
							mimeType: "image/bmp",
						}),
					],
					canSee: true,
				}),
			).rejects.toMatchObject({ code: "attachment_not_ready" });
		});

		it("still stops the turn for a model that cannot see, exactly as before", async () => {
			const conversationId = await newConversation();

			await expect(
				ask({
					conversationId,
					message: "What is in this photo?",
					attachments: [await textFreeImage(conversationId, "holiday.png")],
					canSee: false,
				}),
			).rejects.toMatchObject({ code: "attachment_not_ready" });
		});
	});

	it("gets a plain text message when nothing is attached", async () => {
		const conversationId = await newConversation();

		const body = await ask({
			conversationId,
			message: "Hello there",
			canSee: true,
		});

		expect(lastUser(body).content).toEqual(expect.any(String));
		expect(userText(body)).toContain("Hello there");
		expect(userText(body)).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
		expect(JSON.stringify(body)).not.toContain("image_url");
	});

	it("is not sent an earlier turn's picture again: the pixels belong to one turn", async () => {
		const conversationId = await newConversation();
		const photo = await readyImage(conversationId, "kitchen.png");
		const earlier = await createMessage(
			conversationId,
			"user",
			"What is this?",
		);
		await attachArtifactsToMessage({
			userId,
			conversationId,
			messageId: earlier.id,
			artifactIds: [photo.id],
		});
		await createMessage(conversationId, "assistant", "A kitchen.");

		const body = await ask({
			conversationId,
			message: "And what colour are the walls?",
			canSee: true,
		});

		expect(JSON.stringify(body)).toContain("kitchen.png");
		expect(JSON.stringify(body)).not.toContain("image_url");
	});
});

// The pixels go in the turn that attached the picture; afterwards the history
// says what the picture showed. The model that was shown it describes it once,
// in the background (vision/describe.ts), and the description is stored against
// the artifact. Here the fake provider answers that request like any other.
describe("a picture a model was shown", () => {
	it("is described in the background, and a later turn carries the words instead of the pixels", async () => {
		const conversationId = await newConversation();
		// A size no other test uses, so this picture's bytes are its own.
		const photo = await readyImage(conversationId, "kitchen.png", {
			bytes: await photoBytes(321, 123),
		});

		const sent = await ask({
			conversationId,
			message: "What is this?",
			attachments: [photo],
			canSee: true,
		});
		const pictureUrl = imageUrls(sent)[0] ?? "";
		expect(pictureUrl).toMatch(/^data:image\/jpeg;base64,/);
		await vi.waitFor(
			async () => {
				expect(
					(await getImageDescriptions(userId, [photo.id])).get(photo.id),
				).toBeTypeOf("string");
			},
			{ timeout: 4000 },
		);
		const description =
			(await getImageDescriptions(userId, [photo.id])).get(photo.id) ?? "";
		expect(description.length).toBeGreaterThan(0);

		expect(descriptionRequestsFor(pictureUrl)).toBe(1);
		const earlier = await createMessage(
			conversationId,
			"user",
			"What is this?",
		);
		await attachArtifactsToMessage({
			userId,
			conversationId,
			messageId: earlier.id,
			artifactIds: [photo.id],
		});
		await createMessage(conversationId, "assistant", "A kitchen.");

		const body = await ask({
			conversationId,
			message: "And what colour are the walls?",
			canSee: true,
		});

		const history = JSON.stringify(body);
		expect(history).toContain(`[image: kitchen.png: ${description}]`);
		expect(history).not.toContain("[attachment: kitchen.png]");
		expect(history).not.toContain("image_url");

		// The same photo attached again is the same artifact (uploads are
		// deduplicated per person): it goes as pixels in the new turn all the
		// same, and its description is reused, not written twice (Review Focus 1).
		const again = await ask({
			conversationId,
			message: "Here it is once more.",
			attachments: [photo],
			canSee: true,
		});
		expect(imageUrls(again)).toHaveLength(1);
		expect(JSON.stringify(again)).toContain(
			`[image: kitchen.png: ${description}]`,
		);
		// A second description would be asked for in the background; give it the
		// time it would need, then count the requests and the rows.
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(descriptionRequestsFor(pictureUrl)).toBe(1);
		const rows = await db
			.select()
			.from(imageDescriptions)
			.where(eq(imageDescriptions.artifactId, photo.id));
		expect(rows).toHaveLength(1);
		expect(rows[0].description).toBe(description);
	});

	it("keeps its name in the history when it was never described", async () => {
		const conversationId = await newConversation();
		const photo = await readyImage(conversationId, "garden.png");
		const earlier = await createMessage(conversationId, "user", "And this?");
		await attachArtifactsToMessage({
			userId,
			conversationId,
			messageId: earlier.id,
			artifactIds: [photo.id],
		});
		await createMessage(conversationId, "assistant", "A garden.");

		const body = await ask({
			conversationId,
			message: "What grows there?",
			canSee: true,
		});

		expect(JSON.stringify(body)).toContain("[attachment: garden.png]");
	});
});

describe("a model that cannot see", () => {
	it("is sent no picture, is told so in one line, and still has the extracted text", async () => {
		const conversationId = await newConversation();

		const body = await ask({
			conversationId,
			message: "What is the total?",
			attachments: [await readyImage(conversationId, "receipt.png")],
			canSee: false,
		});

		expect(imageUrls(body)).toEqual([]);
		expect(JSON.stringify(body)).not.toContain("image_url");
		const text = userText(body);
		expect(text).toContain(CANNOT_SEE_IMAGES_GUIDANCE);
		// Its one line is the whole story: no per-picture "could not be shown".
		expect(text).not.toContain("could not be shown to you");
		expect(text).toContain("Text read from receipt.png");
		// The line rides the turn guidance, after the message, like the rest.
		expect(text.indexOf(CANNOT_SEE_IMAGES_GUIDANCE)).toBeGreaterThan(
			text.indexOf("## Turn Guidance"),
		);
	});

	it("is told nothing about pictures when the message attaches none", async () => {
		const conversationId = await newConversation();

		const body = await ask({
			conversationId,
			message: "Hello there",
			canSee: false,
		});

		expect(userText(body)).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
	});

	it("is told nothing about pictures when the message attaches a document", async () => {
		const conversationId = await newConversation();
		const document = await createArtifact({
			userId,
			conversationId,
			type: "normalized_document",
			name: "notes.txt",
			mimeType: "text/plain",
			extension: "txt",
			sizeBytes: 40,
			contentText: "Meeting notes: ship the report on Friday morning.",
		});

		const body = await ask({
			conversationId,
			message: "Summarise the notes",
			attachments: [document],
			canSee: false,
		});

		expect(userText(body)).not.toContain(CANNOT_SEE_IMAGES_GUIDANCE);
	});
});

describe("buildConstructedContext", () => {
	const limits = {
		maxModelContext: 40_000,
		compactionUiThreshold: 32_000,
		targetConstructedContext: 24_000,
	};

	it("reports the pictures without reading a file when the model cannot see", async () => {
		const conversationId = await newConversation();
		const photo = await readyImage(conversationId, "a.png");

		const result = await buildConstructedContext({
			userId,
			conversationId,
			message: "What is this?",
			attachmentIds: [photo.id],
			contextLimits: limits,
			collectImages: false,
		});

		expect(result.turnImages.images).toEqual([]);
		expect(result.turnImages.hasImageAttachments).toBe(true);
	});

	it("prepares the pictures once and hands them to a rebuild", async () => {
		const conversationId = await newConversation();
		const photo = await readyImage(conversationId, "a.png");
		const turn = {
			userId,
			conversationId,
			message: "What is this?",
			attachmentIds: [photo.id],
			contextLimits: limits,
			collectImages: true,
		};
		const first = await buildConstructedContext(turn);
		expect(first.turnImages.images).toHaveLength(1);
		expect(first._reuseData?.turnImages).toBe(first.turnImages);

		// The file is gone: a rebuild that read it again would find nothing.
		await rm(join(process.cwd(), photo.storagePath ?? ""));
		const rebuilt = await buildConstructedContext({
			...turn,
			reuseFrom: first._reuseData,
		});

		expect(rebuilt.turnImages).toBe(first.turnImages);
		expect(rebuilt._reuseData).toBeUndefined();
	});

	it("gives up history to the pictures it carries, by their own prepared size", async () => {
		const conversationId = await newConversation();
		for (let turn = 0; turn < 14; turn += 1) {
			await createMessage(conversationId, "user", `Question ${turn}?`);
			await createMessage(
				conversationId,
				"assistant",
				`Answer ${turn}. ${"A fairly long answer sentence. ".repeat(180)}`,
			);
		}
		const attachmentIds = [
			(
				await readyImage(conversationId, "wide.png", {
					bytes: await photoBytes(1600, 1000),
				})
			).id,
			(
				await readyImage(conversationId, "square.png", {
					bytes: await photoBytes(1600, 1600),
				})
			).id,
		];
		const turn = {
			userId,
			conversationId,
			message: "Compare these with what we discussed",
			attachmentIds,
			contextLimits: limits,
		};

		const without = await buildConstructedContext({
			...turn,
			collectImages: false,
		});
		const withPictures = await buildConstructedContext({
			...turn,
			collectImages: true,
		});

		// 1,600 + 2,500 tokens: each picture at its own prepared size.
		expect(
			withPictures.turnImages.images.map(
				(entry) => entry.image.estimatedTokens,
			),
		).toEqual([1600, 2500]);
		expect(withPictures.historyWindow.includedTurnCount).toBeGreaterThan(0);
		expect(withPictures.historyWindow.includedTurnCount).toBeLessThan(
			without.historyWindow.includedTurnCount,
		);
	});
});
