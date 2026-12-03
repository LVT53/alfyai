// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { HISTORY_PREVIEWS, kindHasHistory } from "./history-previews";

describe("the History preview registry", () => {
	it.each(["image", "video"] as const)(
		"loads %s History lazily",
		async (kind) => {
			expect(kindHasHistory(kind)).toBe(true);
			const module = await HISTORY_PREVIEWS[kind]?.();
			expect(module?.default).toBeTypeOf("function");
		},
	);

	it("keeps the kinds that have none without one", () => {
		expect(kindHasHistory("file")).toBe(false);
		expect(kindHasHistory(null)).toBe(false);
	});
});
