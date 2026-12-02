// @vitest-environment jsdom
import { render } from "@testing-library/svelte";
import { expect, it } from "vitest";
import Meter from "./Meter.svelte";

it("allocates the entire track in proportion to finite positive values", () => {
	const { container } = render(Meter, {
		segments: [
			{ value: 3, color: "var(--chart-1)" },
			{ value: 1, color: "var(--chart-2)" },
			{ value: 0, color: "var(--chart-3)" },
			{ value: Number.NaN, color: "var(--chart-4)" },
		],
	});
	const segments = [...container.querySelectorAll<HTMLElement>(".meter-seg")];
	expect(segments.map(({ style }) => style.flexGrow)).toEqual(["0.75", "0.25"]);
});
