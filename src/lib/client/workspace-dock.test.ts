import { describe, expect, it } from "vitest";
import {
	CHAT_COLUMN_FLOOR,
	dockedPanelWidth,
	dockedWidthCss,
	sidebarFoldsForPanel,
} from "./workspace-dock";

describe("the docked panel's width", () => {
	it("is what it asks for when the stage has room for it and the chat", () => {
		expect(dockedPanelWidth(700, 1600)).toBe(700);
	});

	it("never takes more than 68% of the stage", () => {
		// 1140 is the 1440 window with the sidebar open: 68% is 775.2.
		expect(dockedPanelWidth(950, 1140)).toBeCloseTo(775.2, 5);
	});

	it("gives up width before the chat column goes under the floor", () => {
		// 1052 is the 1100 window with the sidebar on its rail: 68% would leave 337.
		const panel = dockedPanelWidth(950, 1052);
		expect(1052 - panel).toBe(CHAT_COLUMN_FLOOR);
		expect(panel).toBeLessThan(0.68 * 1052);
	});

	it("is never narrower than a panel can be used", () => {
		// At the dock breakpoint the chat keeps its floor and the divider still has room to move.
		expect(dockedPanelWidth(950, 768)).toBe(404);
		// And never more than the stage there is.
		expect(dockedPanelWidth(950, 300)).toBe(300);
	});

	it("is spelled in CSS the same way, so the browser and the script cannot disagree", () => {
		expect(dockedWidthCss(950)).toBe(
			"max(min(320px, 100%), min(950px, 68%, calc(100% - 364px)))",
		);
	});
});

describe("the sidebar folded for an open panel", () => {
	it("folds at every desktop width while the panel is open, not only where the chat is squeezed", () => {
		// The old rule left the sidebar open at 1440 (the chat had room) and folded it at 1280.
		expect(sidebarFoldsForPanel(true, "desktop", 1440)).toBe(true);
		expect(sidebarFoldsForPanel(true, "desktop", 1280)).toBe(true);
		expect(sidebarFoldsForPanel(true, "desktop", 1100)).toBe(true);
	});

	it("leaves the reader's sidebar alone while the panel is closed", () => {
		expect(sidebarFoldsForPanel(false, "desktop", 1440)).toBe(false);
	});

	it("never folds a phone's drawer or a tablet's", () => {
		expect(sidebarFoldsForPanel(true, "phone", 390)).toBe(false);
		expect(sidebarFoldsForPanel(true, "tablet", 900)).toBe(false);
	});

	it("waits for the browser to measure its window", () => {
		expect(sidebarFoldsForPanel(true, "desktop", 0)).toBe(false);
	});
});
