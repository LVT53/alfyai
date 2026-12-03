// @vitest-environment jsdom
import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@testing-library/svelte";
import { tick } from "svelte";
import {
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	it,
	vi,
} from "vitest";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import type { CanvasNode } from "$lib/shared/artifacts/canvas";
import { uiLanguage } from "$lib/stores/settings";

const api = vi.hoisted(() => ({
	createArtifactComment: vi.fn(),
	updateNote: vi.fn(),
	deleteNote: vi.fn(),
	fetchArtifact: vi.fn(),
}));
vi.mock("$lib/client/api/artifacts", () => api);

const viewport = vi.hoisted(() => ({ phone: false }));
vi.mock("$lib/utils/viewport.svelte", async (importOriginal) => ({
	...(await importOriginal<typeof import("$lib/utils/viewport.svelte")>()),
	isPhoneViewport: () => viewport.phone,
	watchPhoneViewport: () => () => {},
}));

import { CanvasCommentsController } from "./_lib/comments-controller.svelte";
import CanvasComments from "./CanvasComments.svelte";

// The comments list of a board, beside it, over it or in a sheet: which threads
// it shows and how, what the reader can do in it, and how it is shown. The state
// is a REAL controller (the list is nothing without it); only the network is
// faked. Pins and the camera are the layer's and the e2e's.

beforeAll(() => {
	Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
	uiLanguage.set("en");
	viewport.phone = false;
	for (const fn of Object.values(api)) fn.mockReset();
	api.fetchArtifact.mockResolvedValue({
		artifact: { versionNumber: 1 },
		versions: [],
		comments: [],
	});
});

afterEach(() => {
	cleanup();
});

function thread(
	id: string,
	anchor: ArtifactComment["anchor"],
	extra: Partial<ArtifactComment> = {},
): ArtifactComment {
	return {
		id,
		artifactId: "board-1",
		parentId: null,
		anchor,
		author: "user",
		body: `Comment ${id}`,
		status: "open",
		createdAt: Date.now(),
		replies: [],
		...extra,
	};
}

const NODES: CanvasNode[] = [
	{
		id: "note-museum",
		type: "sticky",
		position: { x: 0, y: 0 },
		data: { kind: "sticky", text: "Museum, 14:00", tone: "mint" },
	},
	{
		id: "frame-a",
		type: "frame",
		position: { x: 0, y: 0 },
		data: { kind: "frame", label: "Saturday", width: 300, height: 200 },
	},
];

function mount(
	threads: ArtifactComment[],
	options: { open?: boolean; panelWidth?: number } = {},
) {
	const controller = new CanvasCommentsController({
		artifactId: "board-1",
		conversationId: null,
		threads,
		beforePost: vi.fn().mockResolvedValue(undefined),
	});
	controller.setNodes(NODES);
	if (options.open !== false) controller.show();
	const view = render(CanvasComments, {
		controller,
		panelWidth: options.panelWidth ?? 1000,
	});
	return { controller, ...view };
}

const NODE_THREAD = thread("a", { kind: "node", nodeId: "note-museum" });
const SPOT_THREAD = thread("b", { kind: "point", x: 10, y: 20 });

describe("board notes", () => {
	it("retains resolved notes and displays their earlier replies without actions", () => {
		const reply = thread("reply", null, {
			parentId: "a",
			author: "alfy",
			body: "Earlier answer.",
		});
		mount([
			{ ...NODE_THREAD, status: "resolved", replies: [reply] },
			SPOT_THREAD,
		]);
		expect(screen.getByRole("heading", { name: "Notes" })).toBeTruthy();
		const [onBlock, onSpot] = screen.getAllByTestId("canvas-note");
		expect(within(onBlock).getByText("Museum, 14:00")).toBeTruthy();
		expect(within(onBlock).getByText("Alfy, earlier:")).toBeTruthy();
		expect(within(onBlock).getByText("Earlier answer.")).toBeTruthy();
		expect(within(onBlock).getAllByRole("button")).toHaveLength(3);
		expect(within(onSpot).getByText("A spot on the board")).toBeTruthy();
	});

	it("saves an edit from the note card", async () => {
		mount([NODE_THREAD]);
		await fireEvent.click(screen.getByRole("button", { name: "Edit note" }));
		await fireEvent.input(screen.getByRole("textbox", { name: "Edit note" }), {
			target: { value: "Updated note" },
		});
		await fireEvent.click(screen.getByRole("button", { name: "Save" }));
		await tick();
		expect(api.updateNote).toHaveBeenCalledWith(
			"board-1",
			"a",
			"Updated note",
			null,
		);
		expect(screen.getByText("Updated note")).toBeTruthy();
	});

	it("puts a removed block's note in the fold", async () => {
		mount([thread("orphan", { kind: "node", nodeId: "gone" })]);
		const fold = screen
			.getByText("Notes on removed blocks (1)")
			.closest("details");
		expect(fold?.open).toBe(false);
		expect(
			screen.getByText("The block this note was on is gone."),
		).toBeTruthy();
	});
});

describe("where it is shown", () => {
	it("is a column beside the board when the panel has room for one", () => {
		mount([NODE_THREAD], { panelWidth: 1000 });
		const rail = screen.getByTestId("canvas-comments-rail");
		expect(rail.tagName).toBe("ASIDE");
		expect(rail.getAttribute("aria-label")).toBe("Notes");
		expect(screen.queryByTestId("comments-drawer")).toBeNull();
	});

	it("is a drawer over the board when the panel is too narrow to hold a column beside it", () => {
		mount([NODE_THREAD], { panelWidth: 600 });
		expect(screen.queryByTestId("canvas-comments-rail")).toBeNull();
		const drawer = screen.getByTestId("comments-drawer");
		expect(within(drawer).getByText("Comment a")).toBeTruthy();
		// The drawer carries its own way out.
		expect(within(drawer).getByRole("button", { name: "Close" })).toBeTruthy();
	});

	it("is a sheet on a phone, whatever the width", () => {
		viewport.phone = true;
		mount([NODE_THREAD], { panelWidth: 1000 });
		expect(screen.getByRole("dialog", { name: "Notes" })).toBeTruthy();
		expect(screen.queryByTestId("canvas-comments-rail")).toBeNull();
	});

	it("closes the drawer when the reader goes to a pin: the board is what they came for", async () => {
		const { controller } = mount([NODE_THREAD], { panelWidth: 600 });
		await fireEvent.click(
			screen.getByRole("button", { name: "Museum, 14:00" }),
		);
		expect(controller.open).toBe(false);
		expect(controller.goto).toMatchObject({ commentId: "a" });
	});

	it("leaves the column showing when the reader goes to a pin", async () => {
		const { controller } = mount([NODE_THREAD], { panelWidth: 1000 });
		await fireEvent.click(
			screen.getByRole("button", { name: "Museum, 14:00" }),
		);
		expect(controller.open).toBe(true);
	});

	it("draws nothing while the list is closed", () => {
		mount([NODE_THREAD], { open: false });
		expect(screen.queryByTestId("canvas-comments-rail")).toBeNull();
		expect(screen.queryByTestId("comments-drawer")).toBeNull();
	});
});
