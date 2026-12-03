/**
 * An attachment that tells `onsize` how big an element is laid out, now and
 * whenever that changes. `offsetWidth` and `offsetHeight`, not a bounding box:
 * the floating layers are scaled by the camera's counter-zoom, and what is
 * wanted is the size they have on the screen, which is their own layout size.
 * Without a `ResizeObserver` (jsdom) it reads once.
 */
export function measuredBy(
	onsize: (size: { width: number; height: number }) => void,
): (element: HTMLElement) => undefined | (() => void) {
	return (element) => {
		const read = () =>
			onsize({ width: element.offsetWidth, height: element.offsetHeight });
		read();
		if (typeof ResizeObserver === "undefined") return;
		const observer = new ResizeObserver(read);
		observer.observe(element);
		return () => observer.disconnect();
	};
}
