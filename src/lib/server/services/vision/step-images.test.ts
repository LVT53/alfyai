import { describe, expect, it } from "vitest";
import {
	createStepImageQueue,
	projectStepImageEntries,
	STEP_IMAGE_TURN_BUDGET,
} from "./step-images";
import {
	buildStepImagesMessage,
	STRIPPED_IMAGE_NOTE,
	stripImageParts,
	type TurnImage,
} from "./turn-images";

// Pictures a tool asked the model to see ride in the step after its result: the
// AI SDK turns a tool result into text, so the pixels go in a user message that
// follows it (vision/AGENTS.md). These tests read the messages that are made of
// the queued entries; the model run places them after the result.

function thumb(name: string, base64 = "QUJD"): TurnImage {
	return {
		artifactId: `immich:${name}`,
		name,
		image: {
			base64,
			mediaType: "image/jpeg",
			width: 32,
			height: 24,
			estimatedTokens: 1,
		},
	};
}

const LABEL =
	"Thumbnails from the photos tool, in result order: 1 = a.jpg, 2 = b.jpg";

describe("createStepImageQueue", () => {
	it("hands entries back in the order they were pushed, once", () => {
		const queue = createStepImageQueue();
		queue.push({ label: "first", images: [thumb("a.jpg")] });
		queue.push({ label: "second", images: [thumb("b.jpg")] });

		expect(queue.drain().map((entry) => entry.label)).toEqual([
			"first",
			"second",
		]);
		expect(queue.drain()).toEqual([]);
	});

	it("is empty when nothing was pushed", () => {
		expect(createStepImageQueue().drain()).toEqual([]);
	});

	it("keeps the entries of one queue apart from another's", () => {
		const one = createStepImageQueue();
		const two = createStepImageQueue();
		one.push({ label: "only in one", images: [thumb("a.jpg")] });

		expect(two.drain()).toEqual([]);
		expect(one.drain()).toHaveLength(1);
	});
});

// A turn may show the model so many pictures, however many looks it asks for
// and however many are asked for in one step: the queue of the turn keeps the
// count, and a look takes at most what is left.
describe("the turn's budget of pictures", () => {
	it("is eight", () => {
		expect(STEP_IMAGE_TURN_BUDGET).toBe(8);
		expect(createStepImageQueue().room()).toBe(8);
	});

	it("gives a look what it asks for, up to what is left", () => {
		const queue = createStepImageQueue();

		expect(queue.reserve(3)).toBe(3);
		expect(queue.room()).toBe(5);
		expect(queue.reserve(8)).toBe(5);
		expect(queue.room()).toBe(0);
		expect(queue.reserve(1)).toBe(0);
	});

	it("shares it between looks that ask in the same moment", () => {
		const queue = createStepImageQueue();

		// Two calls of one step both ask before either has downloaded anything.
		const first = queue.reserve(8);
		const second = queue.reserve(8);

		expect([first, second]).toEqual([8, 0]);
	});

	it("takes back what a look did not queue", () => {
		const queue = createStepImageQueue();
		queue.reserve(8);

		queue.release(5);

		expect(queue.room()).toBe(5);
		expect(queue.reserve(8)).toBe(5);
	});

	it("never holds more than the budget, nor less than none", () => {
		const queue = createStepImageQueue();

		queue.release(100);
		expect(queue.room()).toBe(8);
		expect(queue.reserve(100)).toBe(8);
		expect(queue.reserve(-4)).toBe(0);
		expect(queue.reserve(Number.NaN)).toBe(0);
		queue.release(-2);
		expect(queue.room()).toBe(0);
	});

	it("counts whole pictures", () => {
		const queue = createStepImageQueue();

		expect(queue.reserve(2.9)).toBe(2);
		expect(queue.room()).toBe(6);
	});

	it("is spent for the turn: handing the pictures over does not give it back", () => {
		const queue = createStepImageQueue();
		queue.reserve(8);
		queue.push({ label: LABEL, images: [thumb("a.jpg")] });

		queue.drain();

		expect(queue.room()).toBe(0);
	});

	it("is the turn's own: another turn has its eight", () => {
		const one = createStepImageQueue();
		const two = createStepImageQueue();
		one.reserve(8);

		expect(two.room()).toBe(8);
	});

	it("can be made for a smaller budget", () => {
		const queue = createStepImageQueue({ budget: 3 });

		expect(queue.reserve(8)).toBe(3);
		expect(queue.room()).toBe(0);
	});
});

describe("projectStepImageEntries", () => {
	it("makes one user message of an entry: the label, then each picture, without picture numbers", () => {
		const messages = projectStepImageEntries({
			entries: [
				{
					label: LABEL,
					images: [thumb("a.jpg", "QUFB"), thumb("b.jpg", "QkJC")],
				},
			],
			providerCanSee: true,
		});

		expect(messages).toEqual([
			{
				role: "user",
				content: [
					{ type: "text", text: LABEL },
					{ type: "image", image: "QUFB", mediaType: "image/jpeg" },
					{ type: "image", image: "QkJC", mediaType: "image/jpeg" },
				],
			},
		]);
	});

	it("builds the picture parts the way the current message does, so one guard recognises both", () => {
		const images = [thumb("a.jpg"), thumb("b.jpg")];

		const messages = projectStepImageEntries({
			entries: [{ label: LABEL, images }],
			providerCanSee: true,
		});

		expect(messages).toEqual([buildStepImagesMessage(LABEL, images)]);
		// Task 4's guard turns a message built this way into text: the shape is
		// the one it knows.
		const guarded = stripImageParts(messages);
		expect(JSON.stringify(guarded)).not.toContain('"type":"image"');
		expect(JSON.stringify(guarded)).toContain(STRIPPED_IMAGE_NOTE);
	});

	it("makes one message per entry, in the order they were queued", () => {
		const messages = projectStepImageEntries({
			entries: [
				{ label: "first look", images: [thumb("a.jpg")] },
				{ label: "second look", images: [thumb("b.jpg")] },
			],
			providerCanSee: true,
		});

		expect(
			messages.map((message) =>
				Array.isArray(message.content) && message.content[0]?.type === "text"
					? message.content[0].text
					: null,
			),
		).toEqual(["first look", "second look"]);
	});

	it("sends no picture to an attempt on a model that cannot see: the label, then the note", () => {
		const messages = projectStepImageEntries({
			entries: [
				{
					label: LABEL,
					images: [thumb("a.jpg", "SECRETBYTES"), thumb("b.jpg", "MORESECRET")],
				},
			],
			providerCanSee: false,
		});

		expect(messages).toEqual([
			{
				role: "user",
				content: [
					{ type: "text", text: LABEL },
					{ type: "text", text: STRIPPED_IMAGE_NOTE },
				],
			},
		]);
		const wire = JSON.stringify(messages);
		expect(wire).not.toContain('"type":"image"');
		expect(wire).not.toContain("SECRETBYTES");
		expect(wire).not.toContain("MORESECRET");
	});

	it("makes nothing of an empty list", () => {
		expect(
			projectStepImageEntries({ entries: [], providerCanSee: true }),
		).toEqual([]);
	});

	it("does not change the entries it was given", () => {
		const entries = [{ label: LABEL, images: [thumb("a.jpg")] }];
		const before = structuredClone(entries);

		projectStepImageEntries({ entries, providerCanSee: false });

		expect(entries).toEqual(before);
	});

	// A person who keeps connector data local has pictures cleared for a model on
	// their own box (`localOnly`). The messages are built for each attempt, and an
	// attempt can be somewhere else than the model the clearance was given for
	// (a failover to a cloud model that is ticked as seeing): that attempt is sent
	// neither the pictures nor the names of the photos.
	describe("an entry cleared for a model on the person's own box only", () => {
		const NAMED =
			"Thumbnails from the photos tool, in result order: 1 = SECRET-beach.jpg, 3 = SECRET-dunes.jpg";
		const NAMELESS = "Thumbnails from the photos tool, in result order: 1, 3";

		function localOnlyEntry() {
			return {
				label: NAMED,
				labelWithoutNames: NAMELESS,
				localOnly: true as const,
				images: [
					thumb("SECRET-beach.jpg", "SECRETBYTES-1"),
					thumb("SECRET-dunes.jpg", "SECRETBYTES-3"),
				],
			};
		}

		function appended(params: {
			entry?: ReturnType<typeof localOnlyEntry> | Record<string, unknown>;
			providerCanSee: boolean;
			providerIsLocal?: boolean;
		}) {
			return projectStepImageEntries({
				entries: [(params.entry ?? localOnlyEntry()) as never],
				providerCanSee: params.providerCanSee,
				...(params.providerIsLocal === undefined
					? {}
					: { providerIsLocal: params.providerIsLocal }),
			}).at(-1);
		}

		it("shows the pictures and the names to an attempt on the box that can see", () => {
			const message = appended({
				providerCanSee: true,
				providerIsLocal: true,
			});

			expect(message).toEqual({
				role: "user",
				content: [
					{ type: "text", text: NAMED },
					{ type: "image", image: "SECRETBYTES-1", mediaType: "image/jpeg" },
					{ type: "image", image: "SECRETBYTES-3", mediaType: "image/jpeg" },
				],
			});
		});

		it("sends an attempt on another host that can see no picture and no name: a label without names, then the note", () => {
			const message = appended({
				providerCanSee: true,
				providerIsLocal: false,
			});

			expect(message).toEqual({
				role: "user",
				content: [
					{ type: "text", text: NAMELESS },
					{ type: "text", text: STRIPPED_IMAGE_NOTE },
				],
			});
			const wire = JSON.stringify(message);
			expect(wire).not.toContain("SECRET");
			expect(wire).not.toContain('"type":"image"');
		});

		it("takes an attempt whose place is not said for one that is not on the box", () => {
			const message = appended({ providerCanSee: true });

			expect(message).toEqual({
				role: "user",
				content: [
					{ type: "text", text: NAMELESS },
					{ type: "text", text: STRIPPED_IMAGE_NOTE },
				],
			});
		});

		it("sends an attempt on another host that cannot see the same: a label without names, then the note", () => {
			const message = appended({
				providerCanSee: false,
				providerIsLocal: false,
			});

			expect(JSON.stringify(message)).not.toContain("SECRET");
			expect(message).toMatchObject({
				content: [
					{ type: "text", text: NAMELESS },
					{ type: "text", text: STRIPPED_IMAGE_NOTE },
				],
			});
		});

		it("names the photos to an attempt on the box that cannot see: the names stay on the box", () => {
			const message = appended({
				providerCanSee: false,
				providerIsLocal: true,
			});

			expect(message).toEqual({
				role: "user",
				content: [
					{ type: "text", text: NAMED },
					{ type: "text", text: STRIPPED_IMAGE_NOTE },
				],
			});
		});

		it("never falls back to the names when the entry has no label without them", () => {
			const message = appended({
				entry: { ...localOnlyEntry(), labelWithoutNames: undefined },
				providerCanSee: true,
				providerIsLocal: false,
			});

			const wire = JSON.stringify(message);
			expect(wire).not.toContain("SECRET");
			expect(wire).not.toContain('"type":"image"');
			expect(wire).toContain(STRIPPED_IMAGE_NOTE);
		});

		it("does not hold back an entry the person did not ask to keep local", () => {
			const message = appended({
				entry: {
					label: NAMED,
					images: [thumb("SECRET-beach.jpg", "SECRETBYTES-1")],
				},
				providerCanSee: true,
				providerIsLocal: false,
			});

			expect(message).toEqual({
				role: "user",
				content: [
					{ type: "text", text: NAMED },
					{ type: "image", image: "SECRETBYTES-1", mediaType: "image/jpeg" },
				],
			});
		});

		it("holds back only the entries that were cleared for the box, when a step has both", () => {
			const added = projectStepImageEntries({
				entries: [
					localOnlyEntry(),
					{ label: "open look", images: [thumb("open.jpg", "OPENBYTES")] },
				],
				providerCanSee: true,
				providerIsLocal: false,
			});

			expect(JSON.stringify(added[0])).not.toContain("SECRET");
			expect(JSON.stringify(added[0])).toContain(STRIPPED_IMAGE_NOTE);
			expect(JSON.stringify(added[1])).toContain("OPENBYTES");
		});
	});
});
