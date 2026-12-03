// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasNode } from "$lib/shared/artifacts/canvas";
import { emptyCanvasBody } from "$lib/shared/artifacts/canvas-body";
import { uiLanguage } from "$lib/stores/settings";
import { reviewTargets } from "./_lib/review-targets";
import AlfyChangeLayer from "./AlfyChangeLayer.svelte";

// Alfy's change drawn on its own, on a board whose screen and board coordinates
// are the same: the dashed frame while Alfy arranges, a ring on each touched
// block (strong for a moment, then resting), the pill at the corner of them, and
// where the stepper sends the camera. That it sits above a frame's children and
// glides with them is the e2e's (artifact-canvas-review.spec.ts).

beforeEach(() => {
	uiLanguage.set("en");
});
afterEach(() => {
	document.body.innerHTML = "";
});

function sticky(id: string, x: number, y: number): CanvasNode {
	return {
		id,
		type: "sticky",
		position: { x, y },
		width: 200,
		height: 100,
		data: { kind: "sticky", text: `note ${id}`, tone: "yellow" },
	};
}

const NODES: CanvasNode[] = [
	sticky("a", 100, 100),
	sticky("b", 500, 300),
	sticky("c", 900, 100),
];

type Props = Parameters<typeof render<typeof AlfyChangeLayer>>[1];

function mount(props: Record<string, unknown> = {}) {
	const callbacks = {
		oncenter: vi.fn(),
		onopen: vi.fn(),
		onclose: vi.fn(),
		canUndo: () => true,
		onundo: vi.fn(),
	};
	const view = render(AlfyChangeLayer, {
		nodes: NODES,
		viewport: { x: 0, y: 0, zoom: 1 },
		arrangingIds: null,
		pulseIds: [],
		activeId: null,
		goto: null,
		...callbacks,
		...props,
	} as unknown as Props);
	return { ...view, ...callbacks };
}

describe("the arranging frame", () => {
	it("goes around the blocks Alfy is arranging, padded, and says nothing to a screen reader", () => {
		mount({ arrangingIds: ["a", "b"] });
		const frame = screen.getByTestId("canvas-arranging-frame");
		expect(frame.getAttribute("aria-hidden")).toBe("true");
		// a: 100..300 x 100..200, b: 500..700 x 300..400; padded by 14.
		expect(frame.style.left).toBe("86px");
		expect(frame.style.top).toBe("86px");
		expect(frame.style.width).toBe("628px");
		expect(frame.style.height).toBe("328px");
	});

	it("is not drawn when Alfy is not arranging, or names nothing that is on the board", () => {
		mount({ arrangingIds: [] });
		expect(screen.queryByTestId("canvas-arranging-frame")).toBeNull();
	});
});

describe("the landing", () => {
	it("rings changed blocks, outlines refusals, and steps to a removed ghost", () => {
		const old = { ...emptyCanvasBody(), nodes: NODES };
		const after = { ...old, nodes: [sticky("a", 160, 100), NODES[1]] };
		const targets = reviewTargets(old, after, "A change");
		const { oncenter } = mount({
			nodes: after.nodes,
			targets,
			refusedIds: ["b"],
			goto: { id: "c", token: 1 },
		});
		expect(
			screen
				.getAllByTestId("canvas-alfy-ring")
				.find((ring) => ring.dataset.nodeId === "b"),
		).toHaveClass("board-ring--left");
		expect(screen.getByTestId("canvas-alfy-ghost")).toHaveTextContent("note c");
		expect(oncenter).toHaveBeenLastCalledWith({ x: 1000, y: 150 });
	});

	it("opens the removed block's change from its ghost", async () => {
		const before = { ...emptyCanvasBody(), nodes: NODES };
		const after = { ...before, nodes: NODES.slice(1) };
		const { onopen } = mount({
			nodes: after.nodes,
			targets: reviewTargets(before, after, "Removed a note"),
		});
		const ghost = screen.getByTestId("canvas-alfy-ghost");
		await fireEvent.click(ghost);
		expect(onopen).toHaveBeenCalledWith("a", ghost);
	});
});
