// @vitest-environment jsdom
import { expect, it } from "vitest";
import { SERIES } from "./chart-palette";

it("reads the live chart tokens for the remaining canvas charts", () => {
	const style = document.documentElement.style;
	style.setProperty("--chart-1", "var(--accent)");
	style.setProperty("--accent", "#924030");
	style.setProperty("--chart-2", "#42698b");
	try {
		expect(SERIES.llm).toBe("#924030");
		expect(SERIES.turbo).toBe("#42698b");
		expect(SERIES.images).not.toBe(SERIES.extract);
	} finally {
		for (const token of ["--chart-1", "--chart-2", "--accent"])
			style.removeProperty(token);
	}
});
