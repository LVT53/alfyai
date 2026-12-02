import { describe, expect, it } from "vitest";
import { recentWindow } from "./recent-window";

describe("recentWindow", () => {
	it("starts with seven chats and adds twenty per press", () => {
		expect(recentWindow(200, 0)).toEqual({ shown: 7, left: 193 });
		expect(recentWindow(200, 1)).toEqual({ shown: 27, left: 173 });
		expect(recentWindow(200, 2)).toEqual({ shown: 47, left: 153 });
	});

	it("stops at the end of the list", () => {
		expect(recentWindow(30, 2)).toEqual({ shown: 30, left: 0 });
		expect(recentWindow(0, 0)).toEqual({ shown: 0, left: 0 });
	});
});
