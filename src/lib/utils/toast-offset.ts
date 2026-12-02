const TOAST_OBSTACLES = "[data-toast-avoid], .phone-header, .side-panel-head";

/** Publish the lowest visible top-row edge in the fixed region's own CSS pixels. */
export function observeToastOffset(region: HTMLElement): () => void {
	const root = region.ownerDocument;
	const viewport = window.visualViewport;
	const observed = new Set<Element>();
	let frame = 0;

	function update() {
		frame = 0;
		const obstacles = root.querySelectorAll(TOAST_OBSTACLES);
		const current = new Set(obstacles);
		for (const obstacle of observed) {
			if (current.has(obstacle)) continue;
			resize.unobserve(obstacle);
			observed.delete(obstacle);
		}

		const visibleTop = viewport?.offsetTop ?? 0;
		const visibleLeft = viewport?.offsetLeft ?? 0;
		const visibleWidth = viewport?.width ?? window.innerWidth;
		const visibleBottom = visibleTop + (viewport?.height ?? window.innerHeight);
		const visibleRight = visibleLeft + visibleWidth;
		let bottom = visibleTop;
		for (const obstacle of obstacles) {
			if (!observed.has(obstacle)) {
				resize.observe(obstacle, { box: "border-box" });
				observed.add(obstacle);
			}

			const rect = obstacle.getBoundingClientRect();
			const visibility = getComputedStyle(obstacle).visibility;
			if (
				rect.width > 0 &&
				rect.height > 0 &&
				rect.bottom > visibleTop &&
				rect.top < visibleBottom &&
				rect.right > visibleLeft &&
				rect.left < visibleRight &&
				visibility === "visible"
			) {
				bottom = Math.max(bottom, rect.bottom);
			}
		}

		const zoom = region.currentCSSZoom || 1;
		// Preserve half-pixel edges in CSS coordinates at 200% zoom.
		const top = bottom / zoom;
		region.style.setProperty("--app-top-row-height", `${top}px`);
		// At normal scale CSS tracks layout resizes immediately. Only publish
		// horizontal bounds when the visual viewport is smaller (e.g. pinch zoom).
		const layoutWidth = root.documentElement.clientWidth;
		if (visibleWidth < layoutWidth) {
			region.style.setProperty(
				"--toast-viewport-right",
				`${Math.max(0, layoutWidth - visibleRight) / zoom}px`,
			);
			region.style.setProperty(
				"--toast-viewport-width",
				`${visibleWidth / zoom}px`,
			);
		} else {
			region.style.removeProperty("--toast-viewport-right");
			region.style.removeProperty("--toast-viewport-width");
		}
		region.style.setProperty(
			"--toast-available-height",
			`${Math.max(0, visibleBottom / zoom - top)}px`,
		);
	}

	function schedule() {
		if (!frame) frame = requestAnimationFrame(update);
	}

	const resize = new ResizeObserver(schedule);
	const mutations = new MutationObserver((records) => {
		if (
			records.some(({ target, addedNodes, removedNodes }) => {
				if (!(target instanceof Element) || region.contains(target))
					return false;
				if (target.matches(TOAST_OBSTACLES)) return true;
				for (const obstacle of observed) {
					if (target.contains(obstacle)) return true;
				}
				return [...addedNodes, ...removedNodes].some(
					(node) =>
						node instanceof Element &&
						(node.matches(TOAST_OBSTACLES) ||
							node.querySelector(TOAST_OBSTACLES)),
				);
			})
		)
			schedule();
	});
	mutations.observe(root.documentElement, {
		subtree: true,
		childList: true,
		attributes: true,
		attributeFilter: ["class", "style", "hidden", "data-toast-avoid"],
	});
	viewport?.addEventListener("resize", schedule);
	viewport?.addEventListener("scroll", schedule);
	window.addEventListener("resize", schedule);
	window.addEventListener("scroll", schedule, true);
	root.addEventListener("transitionend", schedule);
	root.addEventListener("animationend", schedule);
	update();

	return () => {
		resize.disconnect();
		mutations.disconnect();
		viewport?.removeEventListener("resize", schedule);
		viewport?.removeEventListener("scroll", schedule);
		window.removeEventListener("resize", schedule);
		window.removeEventListener("scroll", schedule, true);
		root.removeEventListener("transitionend", schedule);
		root.removeEventListener("animationend", schedule);
		cancelAnimationFrame(frame);
	};
}
