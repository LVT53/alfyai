import { describe, expect, it, vi } from "vitest";
import { registerComposerQuotes, requestComposerQuote } from "./composer-quote";

describe("requestComposerQuote", () => {
	it("delivers a passage only to its mounted conversation", () => {
		const other = vi.fn();
		const receive = vi.fn();
		const unregisterOther = registerComposerQuotes("other", other);
		const quote = {
			kind: "passage",
			title: "Trip plan",
			text: "Take the train",
		} as const;

		expect(requestComposerQuote("trip", quote)).toBe(false);
		const unregister = registerComposerQuotes("trip", receive);
		try {
			expect(receive).not.toHaveBeenCalled();
			expect(requestComposerQuote("trip", quote)).toBe(true);
			expect(receive).toHaveBeenCalledExactlyOnceWith(quote);
			expect(other).not.toHaveBeenCalled();
		} finally {
			unregister();
			unregisterOther();
		}
		expect(requestComposerQuote("trip", quote)).toBe(false);
	});
});
