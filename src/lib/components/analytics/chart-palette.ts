// Canvas callers need the token's computed value. SVG uses the token directly.
const FALLBACK = ["#c15f3c", "#34506b", "#4f8f8b", "#7a5c85", "#8a8780"];

function categoricalColor(index: number): string {
	const slot = index % FALLBACK.length;
	if (typeof document === "undefined") return FALLBACK[slot];
	const root = document.documentElement;
	const computed = getComputedStyle(root);
	const token = computed.getPropertyValue(`--chart-${slot + 1}`).trim();
	const reference = /^var\((--[a-z-]+)\)$/.exec(token);
	return (
		(reference ? computed.getPropertyValue(reference[1]).trim() : token) ||
		FALLBACK[slot]
	);
}

export const SERIES = {
	get llm() {
		return categoricalColor(0);
	},
	get turbo() {
		return categoricalColor(1);
	},
	get extract() {
		return categoricalColor(2);
	},
	get images() {
		return categoricalColor(3);
	},
};

// The remaining Chart.js surface uses these constants until its SVG migration.
export const GRID_COLOR = "rgba(128,128,128,0.1)";
export const TICK_COLOR = "rgba(128,128,128,0.85)";
