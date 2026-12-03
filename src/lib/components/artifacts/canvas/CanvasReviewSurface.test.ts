// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sampleBoard } from "$lib/shared/artifacts/canvas-fixtures.test-helpers";
import type { CanvasReviewState } from "$lib/shared/artifacts/canvas-review";
import { uiLanguage } from "$lib/stores/settings";

const api = vi.hoisted(() => ({
	fetchCanvasReviewState: vi.fn(),
	acknowledgeCanvasReview: vi.fn(),
	fetchArtifactVersionBody: vi.fn(),
}));
vi.mock("$lib/client/api/artifacts", () => api);

import {
	CanvasReviewController,
	type LandingBoard,
} from "./_lib/review-controller.svelte";
import { reviewTargets } from "./_lib/review-targets";
import CanvasReviewBar from "./CanvasReviewBar.svelte";
import CanvasReviewNotices from "./CanvasReviewNotices.svelte";

// What the reader sees of Alfy's change outside the board itself: the review bar
// below it, and above it the arranging pill, what Alfy skipped and Undo refused.
// A real controller with a fake board and network; the layer on the board has
// its own test.

function state(overrides: Partial<CanvasReviewState> = {}): CanvasReviewState {
	return {
		changes: [
			{
				versionNumber: 2,
				summary: "Planned Sunday",
				touchedIds: ["a", "b"],
				removedCount: 0,
			},
		],
		touchedIds: ["a", "b"],
		removedCount: 0,
		count: 2,
		latestAlfyVersion: 2,
		...overrides,
	};
}

function make() {
	const board: LandingBoard = {
		current: () => sampleBoard(),
		land: vi.fn(),
		place: vi.fn(),
		hold: vi.fn(),
	};
	const host = {
		artifactId: "board-1",
		conversationId: null,
		board: () => board,
		saveNow: vi.fn().mockResolvedValue(undefined),
		guard: vi.fn(() => ({ version: 2, bodyHash: "h2" })),
		saved: vi.fn(),
		adopt: vi.fn(() => null),
		openHistory: vi.fn(),
		reportCount: vi.fn(),
	};
	return { controller: new CanvasReviewController(host), host };
}

beforeEach(() => {
	uiLanguage.set("en");
	for (const fn of Object.values(api)) fn.mockReset();
	api.fetchCanvasReviewState.mockResolvedValue(state());
	api.acknowledgeCanvasReview.mockResolvedValue(
		state({ count: 0, touchedIds: [], changes: [] }),
	);
});
afterEach(() => cleanup());

describe("the changes bar", () => {
	it("offers Done and Undo all and names the changes in the board's words", async () => {
		const { controller } = make();
		const before = sampleBoard();
		const after = { ...before, nodes: before.nodes.slice(1) };
		controller.targets = reviewTargets(before, after, "Planned Sunday");
		controller.change = {
			through: 2,
			touched: [],
			removedCount: 1,
			summary: "Planned Sunday",
		};
		render(CanvasReviewBar, { controller, keptCount: 2 });
		const bar = screen.getByTestId("canvas-review-bar");
		expect(bar).toHaveTextContent("1 block changed");
		expect(bar).toHaveTextContent("Kept your version of 2 blocks");
		expect(screen.queryByRole("button", { name: /Keep/ })).toBeNull();
		await fireEvent.click(screen.getByRole("button", { name: "Done" }));
		expect(api.acknowledgeCanvasReview).toHaveBeenCalledWith(
			"board-1",
			2,
			null,
		);
	});

	it("shows a merge-only message and dismisses it through Done", async () => {
		const { controller } = make();
		const onDone = vi.fn();
		render(CanvasReviewBar, { controller, keptCount: 1, onDone });
		expect(screen.getByTestId("canvas-review-bar")).toHaveTextContent(
			"Kept your version of 1 block",
		);
		await fireEvent.click(screen.getByRole("button", { name: "Done" }));
		expect(onDone).toHaveBeenCalledOnce();
	});

	it("can show the reason for a refusal without displaying the raw block ID", async () => {
		const { controller } = make();
		controller.refusal = {
			message: "",
			items: [
				{
					label: "a new block",
					reason: "nothing is at that position any more",
				},
			],
		};
		render(CanvasReviewBar, { controller });
		await fireEvent.click(screen.getByRole("button", { name: "Show" }));
		expect(screen.getByTestId("canvas-review-bar")).toHaveTextContent(
			"a new block: nothing is at that position any more",
		);
	});
});

describe("above the board", () => {
	it("says Alfy is arranging the board and keeps the summary in the title", () => {
		const { controller } = make();
		controller.beginArranging({ label: "Planned Sunday", ops: [] });
		render(CanvasReviewNotices, { controller });
		expect(screen.getByTestId("canvas-arranging")).toHaveTextContent(
			"Alfy is arranging the board…",
		);
		expect(screen.getByTestId("canvas-arranging")).toHaveAttribute(
			"title",
			"Planned Sunday",
		);
	});

	it("says it plainly when the call gave no summary", () => {
		const { controller } = make();
		controller.beginArranging({ label: null, ops: [] });
		render(CanvasReviewNotices, { controller });
		expect(screen.getByTestId("canvas-arranging")).toHaveTextContent(
			"Alfy is arranging the board…",
		);
	});
});
