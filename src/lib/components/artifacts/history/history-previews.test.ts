// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { HISTORY_PREVIEWS, kindHasHistory } from "./history-previews";

describe("the History preview registry", () => {
	// The import IS the test, and it pulls in the whole History component and
	// everything under it: 6 to 12 seconds cold, which is more than the 5 second
	// default whenever the transform cache is empty or the suite is running beside
	// others. Like the image tests that load a heavy graph, it gets a budget that
	// says so; what it asserts is unchanged.
	it.each(["image", "video"] as const)(
		"loads %s History lazily",
		async (kind) => {
			expect(kindHasHistory(kind)).toBe(true);
			const module = await HISTORY_PREVIEWS[kind]?.();
			expect(module?.default).toBeTypeOf("function");
		},
		30_000,
	);

	it("keeps the kinds that have none without one", () => {
		expect(kindHasHistory("file")).toBe(false);
		expect(kindHasHistory(null)).toBe(false);
	});
});
