// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import type { CanvasNode } from "$lib/shared/artifacts/canvas";
import { uiLanguage } from "$lib/stores/settings";

const api = vi.hoisted(() => ({
	createArtifactComment: vi.fn(),
	updateNote: vi.fn(),
	deleteNote: vi.fn(),
}));
vi.mock("$lib/client/api/artifacts", () => api);

import {
	CanvasCommentsController,
	catcherProps,
	pinsProps,
	selectionPillProps,
	toggleComments,
} from "./comments-controller.svelte";

// The list, pins and editor read the same controller. Mock the API to check the
// board is saved before the note and verify what each result leaves in state.
const NODE: { kind: "node"; nodeId: string } = {
	kind: "node",
	nodeId: "note-1",
};

function thread(
	id: string,
	status: "open" | "resolved" = "open",
): ArtifactComment {
	return {
		id,
		artifactId: "board-1",
		parentId: null,
		anchor: NODE,
		author: "user",
		body: `comment ${id}`,
		status,
		createdAt: 1,
		replies: [],
	};
}

function make(threads: ArtifactComment[] = []) {
	const deps = {
		artifactId: "board-1",
		conversationId: "conv-1" as string | null,
		beforePost: vi.fn().mockResolvedValue(undefined),
	};
	return {
		controller: new CanvasCommentsController({ ...deps, threads }),
		deps,
	};
}

beforeEach(() => {
	uiLanguage.set("en");
	for (const fn of Object.values(api)) fn.mockReset();
});

describe("what the list shows", () => {
	it("counts notes including legacy resolved threads", () => {
		const { controller } = make([
			thread("a"),
			thread("b", "resolved"),
			thread("c"),
		]);
		expect(controller.visibleNotes).toHaveLength(3);
	});

	it("starts with the list and removed-notes fold closed", () => {
		const { controller } = make();
		expect(controller.orphanedOpen).toBe(false);
		expect(controller.open).toBe(false);
	});

	it("prefers the thread the pointer is on to the one that was picked", () => {
		const { controller } = make([thread("a"), thread("b")]);
		controller.select("a");
		expect(controller.activeId).toBe("a");
		controller.hover("b");
		expect(controller.activeId).toBe("b");
		controller.hover(null);
		expect(controller.activeId).toBe("a");
	});
});

describe("opening and placing", () => {
	it("opens the list and asks it to bring a thread into view when its pin is pressed", () => {
		const { controller } = make([thread("a")]);
		controller.select("a");
		expect(controller.open).toBe(true);
		expect(controller.focus).toMatchObject({ commentId: "a" });
		const first = controller.focus?.token ?? 0;
		controller.select("a");
		expect(controller.focus?.token).toBeGreaterThan(first);
	});

	it("starts a comment where the tool placed it: the composer opens with the list", () => {
		const { controller } = make([thread("a")]);
		controller.select("a");
		controller.place({ kind: "point", x: 4, y: 9 });
		expect(controller.draft).toEqual({ kind: "point", x: 4, y: 9 });
		expect(controller.open).toBe(true);
		expect(controller.selectedId).toBeNull();
	});

	it("throws a started comment away, on Cancel and on closing the list, so no pin outlives its composer", () => {
		const { controller } = make();
		controller.place({ kind: "point", x: 1, y: 1 });
		controller.cancelDraft();
		expect(controller.draft).toBeNull();
		controller.place({ kind: "point", x: 1, y: 1 });
		toggleComments(controller);
		expect(controller.open).toBe(false);
		expect(controller.draft).toBeNull();
	});

	it("takes the camera to a thread's pin once per request", () => {
		const { controller } = make([thread("a")]);
		controller.goToThread("a");
		const first = controller.goto;
		expect(first).toMatchObject({ commentId: "a" });
		controller.goToThread("a");
		expect(controller.goto?.token).toBeGreaterThan(first?.token ?? 0);
	});
});

describe("asking Alfy about blocks, or the board", () => {
	const MUSEUM: CanvasNode = {
		id: "note-museum",
		type: "sticky",
		position: { x: 0, y: 0 },
		data: { kind: "sticky", text: "Museum, 14:00", tone: "yellow" },
	};
	const LUNCH: CanvasNode = {
		id: "note-lunch",
		type: "sticky",
		position: { x: 0, y: 100 },
		data: { kind: "sticky", text: "Lunch at the market", tone: "yellow" },
	};

	function withBlocks() {
		const made = make();
		made.controller.setNodes([MUSEUM, LUNCH]);
		return made;
	}

	it("places and cancels a note on the first selected block", () => {
		const { controller } = withBlocks();
		controller.placeOnBlocks(["note-museum", "note-lunch"]);
		expect(controller.draft).toEqual({ kind: "node", nodeId: "note-museum" });
		expect(controller.open).toBe(true);
		controller.cancelDraft();
		controller.placeOnBlocks(["gone"]);
		expect(controller.draft).toBeNull();
	});
});

describe("posting", () => {
	it("posts a new thread on its anchor, and selects the new card", async () => {
		const posted = thread("new");
		api.createArtifactComment.mockResolvedValue(posted);
		const { controller, deps } = make([thread("a")]);
		controller.place(NODE);

		await controller.post(NODE, "Is this still right?");

		expect(api.createArtifactComment).toHaveBeenCalledWith(
			"board-1",
			NODE,
			"Is this still right?",
			"conv-1",
		);
		expect(controller.draft).toBeNull();
		expect(controller.threads.map((item) => item.id)).toEqual(["a", "new"]);
		expect(controller.selectedId).toBe("new");
		expect(deps.beforePost).toHaveBeenCalledOnce();
	});

	it("keeps the started comment when the post fails, and says so by throwing", async () => {
		api.createArtifactComment.mockRejectedValue(new Error("offline"));
		const { controller } = make();
		controller.place(NODE);
		await expect(controller.post(NODE, "hello")).rejects.toThrow("offline");
		expect(controller.draft).toEqual(NODE);
	});
});

describe("what the pins and the catcher are given", () => {
	const api = {
		nodes: [],
		viewport: { x: 4, y: 5, zoom: 0.5 },
		tool: "comment" as const,
		setTool: vi.fn(),
		toBoard: (point: { x: number; y: number }) => point,
		centerOn: vi.fn(),
		setCamera: vi.fn(),
		announce: vi.fn(),
		size: { width: 800, height: 600 },
		readonly: false,
		toolbarBox: null,
	};

	it("hands the pins the threads, the selection, the placed comment and the board's own camera", () => {
		const { controller } = make([thread("a"), thread("b")]);
		controller.select("b");
		controller.place({ kind: "point", x: 1, y: 2 });
		controller.goToThread("a");
		const props = pinsProps(controller, api);
		expect(props.threads.map((item) => item.id)).toEqual(["a", "b"]);
		expect(props.viewport).toEqual(api.viewport);
		expect(props.draft).toEqual({ kind: "point", x: 1, y: 2 });
		expect(props.goto).toMatchObject({ commentId: "a" });
		expect(props.oncenter).toBe(api.centerOn);
	});

	it("turns a pressed pin into the list's selection", () => {
		const { controller } = make([thread("a")]);
		pinsProps(controller, api).onselect("a");
		expect(controller.selectedId).toBe("a");
		expect(controller.open).toBe(true);
	});

	it("turns the selection pill's two buttons into a request to Alfy and a plain comment, and steps the pill aside while the composer is open", () => {
		const { controller } = make();
		controller.setNodes([
			{
				id: "note-1",
				type: "sticky",
				position: { x: 0, y: 0 },
				data: { kind: "sticky", text: "One", tone: "yellow" },
			},
		]);
		const onask = vi.fn();
		const props = selectionPillProps(controller, api, false, onask);
		expect(props.size).toEqual(api.size);
		expect(props.hidden).toBe(false);
		props.onask?.(["note-1"]);
		expect(onask).toHaveBeenCalledWith(["note-1"]);
		expect(controller.draft).toBeNull();
		props.oncomment(["note-1"]);
		expect(selectionPillProps(controller, api, false).hidden).toBe(true);
		expect(controller.draft).toEqual({ kind: "node", nodeId: "note-1" });
	});

	it("tells the pill that Alfy is arranging, so Ask waits", () => {
		const { controller } = make();
		expect(selectionPillProps(controller, api, true).askBusy).toBe(true);
	});

	it("turns a click the catcher placed into a comment waiting for its words", () => {
		const { controller } = make();
		const props = catcherProps(controller, api);
		props.ondraft({ kind: "node", nodeId: "note-1" });
		expect(controller.draft).toEqual({ kind: "node", nodeId: "note-1" });
		expect(props.tool).toBe("comment");
		expect(props.ontoolchange).toBe(api.setTool);
		expect(props.onannounce).toBe(api.announce);
	});
});
