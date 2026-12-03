// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	MOTION_DURATION,
	MOTION_EASING,
	prefersReducedMotion,
	readDurationToken,
	reducedMotionAnimate,
	reducedMotionAware,
	scrollWithMotion,
} from "./motion";

function stubMatchMedia(matches: boolean) {
	vi.stubGlobal(
		"matchMedia",
		vi.fn((query: string) => ({
			matches,
			media: query,
			onchange: null,
			addListener: () => undefined,
			removeListener: () => undefined,
			addEventListener: () => undefined,
			removeEventListener: () => undefined,
			dispatchEvent: () => false,
		})),
	);
}

describe("readDurationToken", () => {
	it.each(["250ms", ".25s", " 0.250s "])(
		"reads %s in milliseconds",
		(value) => {
			const style = document.createElement("div").style;
			style.setProperty("--duration-emphasis", value);
			expect(readDurationToken(style, "emphasis")).toBe(250);
		},
	);

	it("uses the duration default for a missing token", () => {
		expect(
			readDurationToken(document.createElement("div").style, "standard"),
		).toBe(150);
	});
});

describe("prefersReducedMotion", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("returns true when the media query matches", () => {
		stubMatchMedia(true);
		expect(prefersReducedMotion()).toBe(true);
	});

	it("returns false when the media query does not match", () => {
		stubMatchMedia(false);
		expect(prefersReducedMotion()).toBe(false);
	});
});

describe("reducedMotionAware", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("collapses to an instant, zero-duration transition under reduced motion", () => {
		stubMatchMedia(true);
		const inner = vi.fn(() => ({ duration: 300, css: () => "" }));
		const wrapped = reducedMotionAware(inner);

		const config = wrapped(document.createElement("div"), { y: -6 });

		expect(config).toEqual({ duration: 0 });
		expect(inner).not.toHaveBeenCalled();
	});

	it("delegates to the wrapped transition when motion is not reduced", () => {
		stubMatchMedia(false);
		const innerConfig = { duration: 300, css: () => "opacity: 1;" };
		const inner = vi.fn(() => innerConfig);
		const wrapped = reducedMotionAware(inner);

		const node = document.createElement("div");
		const params = { y: -6 };
		const config = wrapped(node, params);

		expect(inner).toHaveBeenCalledWith(node, params);
		expect(config).toBe(innerConfig);
	});
});

// jsdom does not implement the Web Animations API (`Element.prototype.animate`
// is `undefined`), so the "plays a real animation" cases below stub it on the
// test element themselves — the same way a real browser's implementation
// would be exercised for real by the Playwright specs (§7.2/§7.3, Wave 2.5).
describe("reducedMotionAnimate", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("jumps straight to the final keyframe under reduced motion, without calling element.animate", () => {
		stubMatchMedia(true);
		const el = document.createElement("div");
		const animateSpy = vi.fn();
		el.animate = animateSpy as unknown as typeof el.animate;

		const result = reducedMotionAnimate(
			el,
			[
				{ opacity: "0", transform: "translateY(6px)" },
				{ opacity: "1", transform: "none" },
			],
			{ duration: MOTION_DURATION.emphasis, easing: MOTION_EASING.emphasis },
		);

		expect(animateSpy).not.toHaveBeenCalled();
		expect(el.style.opacity).toBe("1");
		expect(el.style.transform).toBe("none");
		return expect(result.finished).resolves.toBeUndefined();
	});

	it("does nothing and still resolves `finished` when given no keyframes", () => {
		stubMatchMedia(false);
		const el = document.createElement("div");
		const animateSpy = vi.fn();
		el.animate = animateSpy as unknown as typeof el.animate;

		const result = reducedMotionAnimate(el, [], {
			duration: MOTION_DURATION.standard,
			easing: MOTION_EASING.out,
		});

		expect(animateSpy).not.toHaveBeenCalled();
		return expect(result.finished).resolves.toBeUndefined();
	});

	it("plays a WAAPI animation with the given tokens and resolves `finished` when it finishes", async () => {
		stubMatchMedia(false);
		const el = document.createElement("div");
		let resolveFinished!: () => void;
		const finished = new Promise<void>((resolve) => {
			resolveFinished = resolve;
		});
		const cancelSpy = vi.fn();
		const animateSpy = vi.fn(() => ({ finished, cancel: cancelSpy }));
		el.animate = animateSpy as unknown as typeof el.animate;

		const keyframes = [{ opacity: "0" }, { opacity: "1" }];
		const result = reducedMotionAnimate(el, keyframes, {
			duration: MOTION_DURATION.emphasis,
			easing: MOTION_EASING.emphasis,
			delay: 60,
		});

		expect(animateSpy).toHaveBeenCalledWith(keyframes, {
			duration: MOTION_DURATION.emphasis,
			easing: MOTION_EASING.emphasis,
			delay: 60,
			fill: "forwards",
		});
		// Nothing jumps the element's own style under real motion — the
		// browser's own animation (not this helper) owns the visual state
		// until it finishes.
		expect(el.style.opacity).toBe("");

		resolveFinished();
		await expect(result.finished).resolves.toBeUndefined();

		result.cancel();
		expect(cancelSpy).toHaveBeenCalledOnce();
	});

	it("defaults the WAAPI fill mode to forwards, but honours an explicit one", () => {
		stubMatchMedia(false);
		const el = document.createElement("div");
		const animateSpy = vi.fn(() => ({
			finished: Promise.resolve(),
			cancel: vi.fn(),
		}));
		el.animate = animateSpy as unknown as typeof el.animate;

		reducedMotionAnimate(el, [{ opacity: "1" }], {
			duration: MOTION_DURATION.micro,
			easing: MOTION_EASING.in,
			fill: "none",
		});

		expect(animateSpy).toHaveBeenCalledWith(
			[{ opacity: "1" }],
			expect.objectContaining({ fill: "none" }),
		);
	});

	it("never rejects `finished`, even when the underlying animation is cancelled mid-flight", async () => {
		stubMatchMedia(false);
		const el = document.createElement("div");
		const animateSpy = vi.fn(() => ({
			finished: Promise.reject(new Error("cancelled")),
			cancel: vi.fn(),
		}));
		el.animate = animateSpy as unknown as typeof el.animate;

		const result = reducedMotionAnimate(el, [{ opacity: "1" }], {
			duration: MOTION_DURATION.standard,
			easing: MOTION_EASING.out,
		});

		await expect(result.finished).resolves.toBeUndefined();
	});
});

describe("MOTION_DURATION / MOTION_EASING", () => {
	it("mirror src/app.css's --duration-*/--ease-* tokens (§9.1)", () => {
		// A plain value check, not a read of app.css — WAAPI options cannot
		// take a `var(...)` reference (see `motion.ts`'s own comment), so
		// these two objects are the JS-side source of truth for callers of
		// `reducedMotionAnimate`; keep them in sync with app.css by hand.
		expect(MOTION_DURATION).toEqual({
			micro: 100,
			standard: 150,
			emphasis: 250,
			settle: 700,
		});
		expect(MOTION_EASING).toEqual({
			out: "cubic-bezier(0.4, 0, 0.2, 1)",
			emphasis: "cubic-bezier(0.2, 0, 0, 1)",
			in: "cubic-bezier(0.4, 0, 1, 1)",
		});
	});
});

describe("scrollWithMotion", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		vi.useRealTimers();
	});

	/** Runs the frames of a 60 Hz screen for `ms` and returns the scroll position at each. */
	function frames(scroller: HTMLElement, ms: number): number[] {
		const seen: number[] = [];
		for (let elapsed = 0; elapsed <= ms; elapsed += 16) {
			vi.advanceTimersByTime(16);
			seen.push(scroller.scrollTop);
		}
		return seen;
	}

	function setup() {
		vi.useFakeTimers({
			toFake: ["requestAnimationFrame", "cancelAnimationFrame"],
		});
		const scroller = document.createElement("div");
		document.body.append(scroller);
		return scroller;
	}

	it("moves in steps, easing out to the exact place", () => {
		stubMatchMedia(false);
		const scroller = setup();
		const onEnd = vi.fn();
		scrollWithMotion(scroller, 1000, { onEnd });
		const seen = frames(scroller, 1000);
		const moving = seen.filter(
			(value, index) => index > 0 && value !== seen[index - 1],
		);
		expect(moving.length, "many frames, not a jump").toBeGreaterThan(8);
		// Eased out: every step is no longer than the one before it, to within a pixel.
		const steps = seen
			.slice(1)
			.map((value, index) => value - (seen[index] ?? 0));
		for (let index = 3; index < steps.length; index++) {
			expect(steps[index] ?? 0).toBeLessThanOrEqual(
				(steps[index - 1] ?? 0) + 1,
			);
		}
		expect(scroller.scrollTop).toBe(1000);
		expect(onEnd).toHaveBeenCalledTimes(1);
	});

	it("runs longer for a long way than for a hop, within the kit's limits", () => {
		stubMatchMedia(false);
		const scroller = setup();
		scrollWithMotion(scroller, 100);
		const hop = frames(scroller, 2000).indexOf(100);
		scroller.scrollTop = 0;
		scrollWithMotion(scroller, 6000);
		const way = frames(scroller, 2000).indexOf(6000);
		expect(hop * 16).toBeGreaterThanOrEqual(MOTION_DURATION.emphasis - 16);
		expect(hop * 16).toBeLessThanOrEqual(MOTION_DURATION.emphasis + 32);
		expect(way * 16).toBeGreaterThan(hop * 16);
		expect(way * 16).toBeLessThanOrEqual(MOTION_DURATION.settle + 32);
	});

	it("arrives at once for a reader who asked for less motion", () => {
		stubMatchMedia(true);
		const scroller = setup();
		const onEnd = vi.fn();
		scrollWithMotion(scroller, 1000, { onEnd });
		expect(scroller.scrollTop).toBe(1000);
		expect(onEnd).toHaveBeenCalledTimes(1);
	});

	it.each(["wheel", "touchstart", "pointerdown", "keydown"])(
		"ends where it is when the person's %s comes",
		(name) => {
			stubMatchMedia(false);
			const scroller = setup();
			const onEnd = vi.fn();
			scrollWithMotion(scroller, 1000, { onEnd });
			frames(scroller, 160);
			const where = scroller.scrollTop;
			expect(where).toBeGreaterThan(0);
			expect(where).toBeLessThan(1000);
			scroller.dispatchEvent(new Event(name, { bubbles: true }));
			expect(onEnd).toHaveBeenCalledTimes(1);
			frames(scroller, 1000);
			expect(scroller.scrollTop, "no further frame moves it").toBe(where);
		},
	);

	it("gives the scroll up when something else moves it, as a native smooth scroll does", () => {
		stubMatchMedia(false);
		const scroller = setup();
		const onEnd = vi.fn();
		scrollWithMotion(scroller, 1000, { onEnd });
		frames(scroller, 160);
		// A script's own scrollTo, or the scrollbar dragged: not one of the app's frames.
		scroller.scrollTop = 900;
		frames(scroller, 1000);
		expect(
			scroller.scrollTop,
			"the later frames leave it where it was put",
		).toBe(900);
		expect(onEnd).toHaveBeenCalledTimes(1);
	});

	it("is ended by the function it returns, once", () => {
		stubMatchMedia(false);
		const scroller = setup();
		const onEnd = vi.fn();
		const stop = scrollWithMotion(scroller, 1000, { onEnd });
		frames(scroller, 64);
		stop();
		stop();
		expect(onEnd).toHaveBeenCalledTimes(1);
	});
});
