import { onTestFinished, vi } from "vitest";

export function simulatedAnimation(schedule: (finish: () => void) => void) {
	let ended = false;
	const finish = () => {
		if (ended) return;
		ended = true;
		animation.onfinish?.();
	};
	const animation = {
		onfinish: null as (() => void) | null,
		finished: Promise.resolve(),
		cancel: vi.fn(() => {
			ended = true;
		}),
		finish: vi.fn(finish),
		play: vi.fn(),
		pause: vi.fn(),
		reverse: vi.fn(),
		commitStyles: vi.fn(),
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	};
	schedule(finish);
	return animation;
}

/** The test observes the middle of an exit, then advances the pending animations itself. */
export function holdAnimations() {
	const previous = Element.prototype.animate;
	const pending: (() => void)[] = [];
	Element.prototype.animate = vi.fn(() =>
		simulatedAnimation((finish) => pending.push(finish)),
	) as unknown as typeof previous;
	onTestFinished(() => {
		Element.prototype.animate = previous;
	});
	return () => {
		while (pending.length) pending.shift()?.();
	};
}
