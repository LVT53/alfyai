// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRepeatedRead } from "./repeated-read";

let hidden = false;
const read = vi.fn();

beforeEach(() => {
	vi.useFakeTimers();
	read.mockClear();
	hidden = false;
	vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

/** How long the planned read waits; it plans nothing itself, so each is one plan. */
function waited(): number | null {
	const before = read.mock.calls.length;
	const from = Date.now();
	if (vi.getTimerCount() === 0) return null;
	vi.runOnlyPendingTimers();
	expect(read).toHaveBeenCalledTimes(before + 1);
	return Date.now() - from;
}

describe("a read that repeats on its own", () => {
	it("waits twice as long while nothing changes, up to its slowest, and is quick again after a change", () => {
		const reads = createRepeatedRead(read, { fastest: 1000, slowest: 5000 });
		const wait = (changed: boolean) => {
			reads.plan(changed);
			return waited();
		};
		expect([false, false, false, false, false].map(wait)).toEqual([
			1000, 2000, 4000, 5000, 5000,
		]);
		expect(wait(true)).toBe(1000);
		expect(wait(false)).toBe(2000);
		reads.quicken();
		expect(wait(false)).toBe(1000);
	});

	it("has one read planned at most, and none once stopped", () => {
		const reads = createRepeatedRead(read);
		reads.plan(true);
		reads.plan(true);
		expect(vi.getTimerCount()).toBe(1);
		reads.stop();
		expect(waited()).toBeNull();
	});

	it("plans nothing in a hidden tab", () => {
		const reads = createRepeatedRead(read);
		hidden = true;
		reads.plan(true);
		expect(waited()).toBeNull();
		hidden = false;
		reads.plan(true);
		expect(waited()).toBe(3000);
	});
});
