import type { TransitionConfig } from "svelte/transition";

/** True when the user has requested reduced motion. SSR-safe (false on the server). */
export function prefersReducedMotion(): boolean {
	return (
		typeof window !== "undefined" &&
		typeof window.matchMedia === "function" &&
		window.matchMedia("(prefers-reduced-motion: reduce)").matches
	);
}

/**
 * Wraps a Svelte transition factory (e.g. `fly`, `fade`) so it collapses to
 * an instant, zero-duration transition under prefers-reduced-motion instead
 * of playing in full.
 *
 * The global CSS override in app.css collapses `animation`/`transition`
 * duration for reduced motion, but Svelte's `css`-based transitions
 * interpolate styles directly rather than going through those CSS
 * properties, so that override can't reach them — this covers the gap.
 */
export function reducedMotionAware<P>(
	transitionFn: (node: Element, params: P) => TransitionConfig,
): (node: Element, params: P) => TransitionConfig {
	return (node, params) => {
		if (prefersReducedMotion()) return { duration: 0 };
		return transitionFn(node, params);
	};
}

/**
 * Durations for the Web Animations API calls this module drives (Artifacts
 * redesign §7.2/§9.1). These are JS-side mirrors of `src/app.css`'s
 * `--duration-*` tokens — WAAPI's `duration`/`easing` options take numbers
 * and plain strings, not `var(...)` references, so a caller cannot simply
 * point `element.animate()` at the CSS custom properties the way a
 * stylesheet rule does. Keep these in sync with app.css by hand; there are
 * only four of them and the redesign spec pins all four values.
 */
export const MOTION_DURATION = {
	micro: 100,
	standard: 150,
	emphasis: 250,
	settle: 700,
} as const;

/** Convert a computed CSS duration to the milliseconds required by Web Animations. */
export function readDurationToken(
	style: CSSStyleDeclaration,
	token: keyof typeof MOTION_DURATION,
): number {
	const raw = style.getPropertyValue(`--duration-${token}`).trim();
	const value = Number.parseFloat(raw);
	if (!Number.isFinite(value)) return MOTION_DURATION[token];
	return raw.endsWith("ms") ? value : value * 1000;
}

/** JS-side mirrors of `src/app.css`'s `--ease-*` tokens. See `MOTION_DURATION`. */
export const MOTION_EASING = {
	out: "cubic-bezier(0.4, 0, 0.2, 1)",
	emphasis: "cubic-bezier(0.2, 0, 0, 1)",
	in: "cubic-bezier(0.4, 0, 1, 1)",
} as const;

/**
 * An easing function for a CSS `cubic-bezier(x1, y1, x2, y2)`: the time `t`
 * (0..1) solved for the curve's x, then its y. For Svelte transitions, which
 * take a function where WAAPI takes the token's string.
 */
function cubicBezier(
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): (t: number) => number {
	const curve = (a: number, b: number, s: number) =>
		3 * a * s * (1 - s) ** 2 + 3 * b * s ** 2 * (1 - s) + s ** 3;
	return (t) => {
		if (t <= 0) return 0;
		if (t >= 1) return 1;
		let low = 0;
		let high = 1;
		for (let step = 0; step < 30; step++) {
			const mid = (low + high) / 2;
			if (curve(x1, x2, mid) < t) low = mid;
			else high = mid;
		}
		return curve(y1, y2, (low + high) / 2);
	};
}

/** `MOTION_EASING` as easing functions, for Svelte transitions (same curves as the `--ease-*` tokens). */
export const MOTION_EASE = {
	out: cubicBezier(0.4, 0, 0.2, 1),
	emphasis: cubicBezier(0.2, 0, 0, 1),
	in: cubicBezier(0.4, 0, 1, 1),
} as const;

export interface MotionAnimateOptions {
	/** Typically one of `MOTION_DURATION`'s values. */
	duration: number;
	/** Typically one of `MOTION_EASING`'s values. */
	easing: string;
	/** Delay in ms before the animation starts — e.g. a stagger offset for one row among several arriving together. */
	delay?: number;
	/** WAAPI fill mode. Defaults to `"forwards"` so the end state holds once the animation finishes — the same state the reduced-motion path below jumps to directly. */
	fill?: FillMode;
}

/** What `reducedMotionAnimate` hands back, whichever path it took. */
export interface MotionAnimation {
	/** Resolves once the element is in its final state. Never rejects, even if the underlying WAAPI animation is cancelled. */
	readonly finished: Promise<void>;
	/** Stops a running animation early. A no-op under reduced motion — the element is already in its final state by the time this could be called. */
	cancel(): void;
}

/**
 * Runs a one-shot `element.animate(...)` for a motion-spec animation (§7.2:
 * list ↔ item push, panel open/close, a card arriving, the Alfy change
 * mark's settle) and, under `prefers-reduced-motion: reduce`, skips the
 * animation entirely and jumps straight to its last keyframe instead (§7.3:
 * "no movement... jump to the final state") — so nothing the animation was
 * conveying (a row's final position, a mark's resting tint) depends on an
 * animation that never played.
 *
 * Not for loops (the writing/shimmer states in §7.2 #10/#25/#30): those are
 * plain CSS `animation: … infinite`, already collapsed to a single static
 * frame by the global `prefers-reduced-motion` override in app.css. This
 * helper is for the transient, JS-triggered animations that override covers.
 *
 * Returns a `MotionAnimation` uniformly on both paths so a caller can
 * `await result.finished` the same way regardless of the user's motion
 * preference, rather than branching on whether an animation actually played.
 */
export function reducedMotionAnimate(
	element: HTMLElement | SVGElement,
	keyframes: Keyframe[],
	options: MotionAnimateOptions,
): MotionAnimation {
	if (prefersReducedMotion() || keyframes.length === 0) {
		applyFinalKeyframe(element, keyframes);
		return { finished: Promise.resolve(), cancel: () => {} };
	}

	const animation = element.animate(keyframes, {
		duration: options.duration,
		easing: options.easing,
		delay: options.delay,
		fill: options.fill ?? "forwards",
	});

	return {
		// `Animation.finished` rejects when the animation is cancelled — this
		// helper's own `cancel()` is a normal, expected way to stop early
		// (e.g. a new arrival interrupting one still settling), not a failure
		// a caller awaiting `finished` should have to catch.
		finished: animation.finished.then(
			() => undefined,
			() => undefined,
		),
		cancel: () => animation.cancel(),
	};
}

/**
 * Applies a keyframe animation's last frame directly, with no animation —
 * `reducedMotionAnimate`'s reduced-motion path. Keyframe property names
 * (e.g. `backgroundColor`) already match `CSSStyleDeclaration`'s own
 * camelCase JS accessors, so this assigns them directly rather than
 * converting to kebab-case for `setProperty`.
 */
function applyFinalKeyframe(
	element: HTMLElement | SVGElement,
	keyframes: Keyframe[],
): void {
	const final = keyframes.at(-1);
	if (!final) return;
	const style = element.style as unknown as Record<string, string>;
	for (const [property, value] of Object.entries(final)) {
		if (
			property === "offset" ||
			property === "easing" ||
			property === "composite"
		)
			continue;
		const resolved = Array.isArray(value) ? value.at(-1) : value;
		if (resolved === undefined || resolved === null) continue;
		style[property] = String(resolved);
	}
}

/** A scroll with motion runs as short as 250ms for a hop and as long as 700ms for a long way. */
const SCROLL_DURATION = {
	min: MOTION_DURATION.emphasis,
	max: MOTION_DURATION.settle,
	/** Pixels of the way that one more millisecond buys, past the shortest run. */
	pxPerMs: 5,
} as const;

/**
 * Scrolls an element (or the window) to `top` the way the kit moves things: the
 * emphasis ease-out, 250ms for a hop and up to 700ms for a long way, or at once
 * under reduced motion.
 *
 * The app draws it frame by frame instead of asking the browser for
 * `behavior: "smooth"`: that one is the browser's own, and where the browser (or
 * the system under it) has scrolling animations off, it jumps. This one moves the
 * same everywhere. The person's own wheel, touch, key or pointer press, or anything
 * else that moves the scroll meanwhile, ends it where it is, as a native smooth
 * scroll would end.
 *
 * Returns a function that ends the scroll early. `onEnd` runs once, when the
 * scroll has arrived or has been ended.
 */
export function scrollWithMotion(
	scroller: Element | Window,
	top: number,
	options: { onEnd?: () => void } = {},
): () => void {
	const element = "scrollTop" in scroller ? scroller : null;
	const read = () => (element ? element.scrollTop : window.scrollY);
	const write = (value: number) => {
		if (element) element.scrollTop = value;
		else window.scrollTo(0, value);
	};
	const from = read();
	const distance = top - from;
	if (prefersReducedMotion() || Math.abs(distance) < 1) {
		write(top);
		options.onEnd?.();
		return () => undefined;
	}
	const duration = Math.min(
		SCROLL_DURATION.max,
		Math.max(SCROLL_DURATION.min, Math.abs(distance) / SCROLL_DURATION.pxPerMs),
	);
	const interrupts = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
	let frame = 0;
	let ended = false;
	let startedAt: number | undefined;
	const end = () => {
		if (ended) return;
		ended = true;
		cancelAnimationFrame(frame);
		for (const name of interrupts)
			scroller.removeEventListener(name, end, true);
		options.onEnd?.();
	};
	let written: number | undefined;
	const step = (now: number) => {
		// Something else moved it since the last frame (a script's own `scrollTo`, the
		// scrollbar dragged): it is theirs now, as a native smooth scroll would give it up.
		if (written !== undefined && Math.abs(read() - written) > 2) return end();
		startedAt ??= now;
		const progress = Math.min(1, Math.max(0, (now - startedAt) / duration));
		written = from + distance * MOTION_EASE.emphasis(progress);
		write(written);
		if (progress < 1) frame = requestAnimationFrame(step);
		else end();
	};
	for (const name of interrupts)
		scroller.addEventListener(name, end, { capture: true, passive: true });
	frame = requestAnimationFrame(step);
	return end;
}

/**
 * Scrolls the page's own scroller (the nearest one that scrolls, else the window)
 * until `target` sits at its top edge, `scroll-margin` and `scroll-padding` kept,
 * with `scrollWithMotion`'s motion. `scrollIntoView({ block: "start" })` with
 * the kit's motion in place of the browser's.
 */
export function scrollIntoViewWithMotion(
	target: HTMLElement,
	options: { onEnd?: () => void } = {},
): () => void {
	let scroller: HTMLElement | null = target.parentElement;
	while (
		scroller &&
		!(
			scroller.scrollHeight > scroller.clientHeight &&
			/auto|scroll|overlay/.test(getComputedStyle(scroller).overflowY)
		)
	)
		scroller = scroller.parentElement;
	const root = scroller ?? document.documentElement;
	const zoom = root.currentCSSZoom || 1;
	const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop);
	const padding = scroller
		? Number.parseFloat(getComputedStyle(scroller).scrollPaddingTop)
		: 0;
	const now = scroller ? scroller.scrollTop : window.scrollY;
	const edge = scroller ? scroller.getBoundingClientRect().top : 0;
	const wanted =
		now +
		(target.getBoundingClientRect().top - edge) / zoom -
		(Number.isFinite(margin) ? margin : 0) -
		(Number.isFinite(padding) ? padding : 0);
	const room = Math.max(0, root.scrollHeight - root.clientHeight);
	return scrollWithMotion(
		scroller ?? window,
		Math.min(room, Math.max(0, wanted)),
		options,
	);
}
