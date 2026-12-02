import { REPORT_ZOOM_KIND } from "$lib/shared/read-aloud/report-bridge";

export function readReportZoom(
	event: MessageEvent,
	frame: HTMLIFrameElement,
):
	| { type: "wheel"; direction: 1 | -1 }
	| { type: "pinch"; ratio: number }
	| null {
	// Only the opaque, app-rendered report in this very iframe can move its zoom.
	if (
		!frame.contentWindow ||
		event.source !== frame.contentWindow ||
		event.origin !== "null"
	)
		return null;
	const data = event.data;
	if (data?.v !== 1 || data.kind !== REPORT_ZOOM_KIND) return null;
	if (
		data.type === "wheel" &&
		(data.direction === 1 || data.direction === -1)
	) {
		return { type: "wheel", direction: data.direction };
	}
	if (
		data.type === "pinch" &&
		typeof data.ratio === "number" &&
		Number.isFinite(data.ratio) &&
		data.ratio > 0
	) {
		return { type: "pinch", ratio: data.ratio };
	}
	return null;
}
