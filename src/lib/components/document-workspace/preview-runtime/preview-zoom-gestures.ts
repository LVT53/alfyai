import {
	distanceOf,
	zoomFrom,
} from "$lib/components/artifacts/image/pinch-zoom";

const bounds = { min: 0.5, max: 3 };

export function previewZoomGestures(
	node: HTMLElement,
	controls: {
		getZoom: () => number;
		setZoom: (scale: number) => void;
		enabled?: () => boolean;
	},
) {
	let start: { distance: number; scale: number } | null = null;
	let frame: number | undefined;
	const distance = (touches: TouchList) =>
		distanceOf(
			{ x: touches[0].clientX, y: touches[0].clientY },
			{ x: touches[1].clientX, y: touches[1].clientY },
		);

	function touchStart(event: TouchEvent) {
		if (controls.enabled?.() === false) return;
		start =
			event.touches.length === 2
				? { distance: distance(event.touches), scale: controls.getZoom() }
				: null;
	}

	function touchMove(event: TouchEvent) {
		if (controls.enabled?.() === false || !start || event.touches.length !== 2)
			return;
		event.preventDefault();
		const scale = zoomFrom(
			start,
			{ distance: distance(event.touches) },
			bounds,
		);
		if (frame !== undefined) cancelAnimationFrame(frame);
		frame = requestAnimationFrame(() => {
			frame = undefined;
			controls.setZoom(scale);
		});
	}

	function touchEnd() {
		start = null;
	}

	function wheel(event: WheelEvent) {
		if (
			controls.enabled?.() === false ||
			(!event.ctrlKey && !event.metaKey) ||
			event.deltaY === 0
		)
			return;
		event.preventDefault();
		controls.setZoom(controls.getZoom() + (event.deltaY < 0 ? 0.12 : -0.12));
	}

	const listeners = new AbortController();
	const { signal } = listeners;
	node.addEventListener("touchstart", touchStart, { signal, passive: true });
	node.addEventListener("touchmove", touchMove, { signal, passive: false });
	node.addEventListener("touchend", touchEnd, { signal, passive: true });
	node.addEventListener("touchcancel", touchEnd, { signal, passive: true });
	node.addEventListener("wheel", wheel, { signal, passive: false });
	return {
		destroy() {
			listeners.abort();
			if (frame !== undefined) cancelAnimationFrame(frame);
		},
	};
}
