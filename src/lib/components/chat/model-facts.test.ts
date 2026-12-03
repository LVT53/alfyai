import { describe, expect, it } from "vitest";
import { modelReplyPrice, modelRunsFree, modelSpeed } from "./model-facts";

describe("model guide facts", () => {
	it.each([
		[60, "fast", "45"],
		[59, "steady", "44"],
		[33, "steady", "25"],
		[32, "slower", "24"],
		[20, "slower", "15"],
		[19, "slow", "14"],
	])(
		"converts %i tokens per second to words and a speed band",
		(input, speed, words) => {
			expect(modelSpeed(input, "en")).toEqual({ speed, words });
		},
	);

	it("omits unconfigured speeds", () => {
		expect(modelSpeed(null, "en")).toBeNull();
		expect(modelSpeed(0, "en")).toBeNull();
	});

	const price = {
		guideNoCost: false,
		inputUsdMicrosPer1m: 10_000_000,
		outputUsdMicrosPer1m: 50_000_000,
	};

	it("estimates each reply using the input and output prices in the reader’s language", () => {
		expect(modelReplyPrice(price, "en")).toEqual({
			kind: "estimate",
			amount: "$0.04",
		});
		expect(modelReplyPrice(price, "hu")).toEqual({
			kind: "estimate",
			amount: "0,04\u00a0$",
		});
	});

	it("distinguishes free, unconfigured and inexpensive replies", () => {
		expect(modelReplyPrice({ ...price, guideNoCost: true }, "en")).toEqual({
			kind: "free",
		});
		const unset = { ...price, inputUsdMicrosPer1m: 0, outputUsdMicrosPer1m: 0 };
		expect(modelReplyPrice(unset, "en")).toBeNull();
		expect(
			modelReplyPrice({ ...unset, outputUsdMicrosPer1m: 100 }, "en"),
		).toEqual({ kind: "estimate", amount: "$0.00000006" });
	});

	describe("a model that runs free", () => {
		const unpriced = {
			...price,
			inputUsdMicrosPer1m: 0,
			outputUsdMicrosPer1m: 0,
		};

		it("is free when the admin ticked Show as no cost, whatever the price says", () => {
			expect(modelRunsFree({ ...price, guideNoCost: true })).toBe(true);
		});

		it("is free when it has no price and runs on a private host, from the model or its provider", () => {
			expect(modelRunsFree(unpriced, true)).toBe(true);
			expect(modelRunsFree({ ...unpriced, allowsPersonalData: true })).toBe(
				true,
			);
			// The model's own answer wins over its provider's.
			expect(
				modelRunsFree({ ...unpriced, allowsPersonalData: false }, true),
			).toBe(false);
		});

		it("is an unknown price, not a free one, on a public host or with a price", () => {
			expect(modelRunsFree(unpriced)).toBe(false);
			expect(modelRunsFree(unpriced, false)).toBe(false);
			expect(modelRunsFree(price, true)).toBe(false);
		});
	});
});
