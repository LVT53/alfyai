import { expect, it } from "vitest";
import {
	focusedSectionIndex,
	sectionAtScroll,
	sectionFromHash,
} from "./section-index";

it("ignores malformed and unknown fragments", () => {
	const ids = ["first", "two words"];
	expect(sectionFromHash("#two%20words", ids)).toBe("two words");
	expect(sectionFromHash("#%e", ids)).toBeUndefined();
	expect(sectionFromHash("#missing", ids)).toBeUndefined();
});

it("tracks the preceding section and selects the last one at the bottom", () => {
	const sections = [
		{ id: "first", top: 0 },
		{ id: "middle", top: 100 },
		{ id: "last", top: 300 },
	];
	expect(sectionAtScroll(sections, 120, false)).toBe("middle");
	expect(sectionAtScroll(sections, 130, true)).toBe("last");
	expect(sectionAtScroll([], 130, true)).toBeUndefined();
});

it("moves keyboard focus without changing selection", () => {
	expect(focusedSectionIndex("ArrowUp", 0, 3)).toBe(2);
	expect(focusedSectionIndex("ArrowDown", 2, 3)).toBe(0);
	expect(focusedSectionIndex("Home", 1, 3)).toBe(0);
	expect(focusedSectionIndex("End", 1, 3)).toBe(2);
	expect(focusedSectionIndex("Enter", 1, 3)).toBeUndefined();
});
