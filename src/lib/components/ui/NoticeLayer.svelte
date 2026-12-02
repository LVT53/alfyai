<script lang="ts">
import type { Snippet } from "svelte";

let { children, reserveBand }: { children: Snippet; reserveBand: boolean } =
	$props();
let layer = $state<HTMLDivElement>();
let reservedHeight = $state(0);

// Keep the overlay above the composer. Only the signed-out band reserves
// route space, through its lower edge, so navigation remains usable.
$effect(() => {
	const stack = layer;
	const main = stack?.parentElement;
	const reserve = reserveBand;
	if (!stack || !main) return;

	let frame = 0;
	let composer: HTMLElement | null = null;
	const resize = new ResizeObserver(schedule);
	resize.observe(main);
	resize.observe(stack);

	function measure() {
		frame = 0;
		const active = stack?.firstElementChild;
		const current = active
			? (main?.querySelector<HTMLElement>("[data-notice-clearance]") ?? null)
			: null;
		if (current !== composer) {
			if (composer) resize.unobserve(composer);
			if (current) resize.observe(current);
			composer = current;
		}

		if (composer?.getClientRects().length && stack) {
			const top =
				composer.getBoundingClientRect().top -
				stack.getBoundingClientRect().top;
			stack.style.setProperty(
				"--notice-clearance-height",
				`${Math.max(0, top / (stack.currentCSSZoom || 1))}px`,
			);
		} else {
			stack?.style.removeProperty("--notice-clearance-height");
		}

		const band = reserve
			? stack?.querySelector<HTMLElement>(".notice--band")
			: null;
		reservedHeight =
			stack && band
				? Math.min(stack.clientHeight, band.offsetTop + band.offsetHeight)
				: 0;
	}

	function schedule() {
		if (!frame) frame = requestAnimationFrame(measure);
	}

	const changes = new MutationObserver((records) => {
		if (
			stack.firstElementChild ||
			records.some(({ target }) => target === stack)
		)
			schedule();
	});
	changes.observe(main, { childList: true, subtree: true });
	changes.observe(stack, {
		childList: true,
		subtree: true,
		characterData: true,
	});
	main.addEventListener("scroll", schedule, true);
	main.addEventListener("transitionend", schedule);
	measure();

	return () => {
		cancelAnimationFrame(frame);
		main.removeEventListener("scroll", schedule, true);
		main.removeEventListener("transitionend", schedule);
		changes.disconnect();
		resize.disconnect();
	};
});
</script>

{#if reservedHeight > 0}
	<div class="notice-reserve" style:height={`${reservedHeight}px`} aria-hidden="true"></div>
{/if}
<div class="notice-layer" bind:this={layer} data-toast-avoid data-testid="notice-layer">
	{@render children()}
</div>
