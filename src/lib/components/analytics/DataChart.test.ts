// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, it } from "vitest";
import DataChart from "./DataChart.svelte";

it("always labels the latest bucket, distinguishes the live bar and lets keyboard users inspect values", async () => {
	const { container } = render(DataChart, {
		title: "Weekly tokens",
		description: "Token use over time",
		emptyLabel: "Nothing to chart",
		points: Array.from({ length: 60 }, (_, index) => ({
			label: `Period ${index}`,
			value: index,
			current: index === 59,
		})),
		formatValue: String,
	});
	const chart = screen.getByRole("img", { name: "Weekly tokens" });
	expect(chart.querySelector("desc")).toHaveTextContent("Token use over time");
	expect(chart.querySelectorAll(".chart-label").length).toBeLessThan(60);
	expect([...chart.querySelectorAll(".chart-label")].at(-1)).toHaveTextContent(
		"Period 59",
	);
	expect(chart.querySelectorAll("rect.chart-bar:not(.is-past)")).toHaveLength(
		1,
	);
	await fireEvent.focus(chart);
	await fireEvent.keyDown(chart, { key: "ArrowLeft" });
	expect(container.querySelector(".chart-tip")).toHaveTextContent(
		"Period 58 · 58",
	);
});
