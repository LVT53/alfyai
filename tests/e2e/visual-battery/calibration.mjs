// Port of the original calibration's noise(row, flag) predicates.
const enforced = new Set([
	"R1",
	"R4",
	"R5",
	"R6",
	"R9",
	"R10",
	"R11",
	"R13",
	"R14",
]);
export function isNoise(state, flag, motion) {
	const { rule, measure, selector, text } = flag;
	if (rule === "R3" && selector.includes("file-open")) return true;
	if (
		rule === "R12" &&
		/xyflow|canvas-node|draggable|nodrag/.test(selector + text)
	)
		return true;
	if (
		rule === "R10" &&
		((motion && measure.type === "CSSTransition") ||
			(!motion && measure.durationMs > 0 && measure.durationMs < 1))
	)
		return true;
	if (
		rule === "R13" &&
		["Model 1", "Model 2", "English", "Magyar"].includes(text)
	)
		return true;
	if (
		rule === "R14" &&
		[
			"chat-error",
			"public-errors",
			"notices-maintenance",
			"files-viewer-broken",
		].includes(state) &&
		text.includes("Failed to load resource")
	)
		return true;
	if (rule === "R11" && selector.includes("svelte-flow")) return true;
	if (
		rule === "R5" &&
		(measure.kind === "toast" ||
			measure.reachableBelowSticky === true ||
			String(measure.coveredBy).includes("canvas-node-toolbar") ||
			/Connection point|Kapcsolódási pont/.test(text) ||
			/draggable|nodrag|canvas-node|xyflow/.test(selector))
	)
		return true;
	return false;
}

export function fingerprint(state, flag, motion) {
	const { rule, measure, selector, text } = flag;
	if (!enforced.has(rule) || isNoise(state, flag, motion)) return null;
	const normalize = (value) =>
		String(value)
			.replace(/https?:\/\/(?:127\.0\.0\.1|localhost):\d+/g, "LOCAL")
			.replace(/:nth-of-type\(\d+\)/g, "")
			.replace(/svelte-[a-zA-Z0-9]+/g, "svelte")
			.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{20,}/gi, "UUID")
			.replace(/\d{3,}/g, "#");
	const detail =
		rule === "R14"
			? text.split("\n")[0]
			: rule === "R6"
				? measure.state
				: ["R1", "R9", "R10", "R13", "R14"].includes(rule)
					? text
					: "";
	return [
		rule,
		normalize(
			rule === "R14"
				? selector.replace(
						/(\/_app\/immutable\/(?:chunks|nodes)\/)[^/]+\.js:\d+$/,
						"$1BUNDLE.js",
					)
				: selector,
		),
		normalize(detail),
	].join(" ");
}

export function newFindings(known, state, flags, motion) {
	return flags.filter((flag) => {
		const key = fingerprint(state, flag, motion);
		return key !== null && !known.includes(key);
	});
}
