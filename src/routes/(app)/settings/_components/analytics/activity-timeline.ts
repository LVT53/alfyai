export type ActivityGranularity = "weekly" | "monthly" | "yearly";

function weekKey(date: Date) {
	const year = date.getFullYear();
	const first = new Date(year, 0, 1);
	const days = Math.floor(
		(Date.UTC(year, date.getMonth(), date.getDate()) - Date.UTC(year, 0, 1)) /
			86_400_000,
	);
	return `${year}-W${String(Math.ceil((days + first.getDay() + 1) / 7)).padStart(2, "0")}`;
}

export function activityTimelinePoints(
	timeline: readonly { label: string; tokens: number }[],
	granularity: ActivityGranularity,
	locale: string,
	now = new Date(),
) {
	const currentMonth = now.toISOString().slice(0, 7);
	const current =
		granularity === "weekly"
			? weekKey(now)
			: currentMonth.slice(0, granularity === "monthly" ? 7 : 4);
	const format = new Intl.DateTimeFormat(
		locale,
		granularity === "weekly"
			? { day: "numeric", month: "short", timeZone: "UTC" }
			: granularity === "monthly"
				? { month: "short", year: "numeric", timeZone: "UTC" }
				: { year: "numeric", timeZone: "UTC" },
	);
	if (!timeline.length) return [];
	const last = timeline[timeline.length - 1];
	const rows =
		last.label < current
			? [...timeline, { label: current, tokens: 0 }]
			: timeline;

	return rows.map(({ label, tokens }) => {
		const [yearText, tail] = label.split("-");
		const year = Number(yearText);
		let date: Date;
		if (granularity === "weekly") {
			const first = new Date(Date.UTC(year, 0, 1));
			const day = 1 - first.getUTCDay() + (Number(tail?.slice(1)) - 1) * 7;
			date = new Date(Date.UTC(year, 0, day));
		} else {
			date = new Date(Date.UTC(year, Number(tail ?? 1) - 1, 1));
		}
		return {
			label: Number.isNaN(date.getTime()) ? label : format.format(date),
			value: tokens,
			current: label === current,
		};
	});
}
