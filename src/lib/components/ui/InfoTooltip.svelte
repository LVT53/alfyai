<script lang="ts">
import { Info } from "@lucide/svelte";
import type { Component, Snippet } from "svelte";

let {
	text = "",
	label = undefined,
	size = 15,
	icon: Icon = Info,
	children = undefined,
}: {
	/** The plain-text bubble. Optional when `children` draws a richer one. */
	text?: string;
	label?: string | undefined;
	size?: number;
	/** The trigger glyph. `Info` by default; pass `HelpCircle` for a "what is
	    this?" affordance rather than a footnote. */
	// biome-ignore lint/suspicious/noExplicitAny: lucide icon props vary by version
	icon?: Component<any>;
	/** Richer bubble content — inline elements only, it renders in a <span>. */
	children?: Snippet;
} = $props();

const tooltipId = $props.id();

let root = $state<HTMLSpanElement>();
let bubble = $state<HTMLSpanElement>();
let hovered = $state(false);
let focused = $state(false);
let tapped = $state(false);
let dismissed = $state(false);
let touch = $state(false);
const open = $derived(!dismissed && (hovered || focused || tapped));

function dismiss() {
	tapped = false;
	dismissed = true;
}

$effect(() => {
	const anchor = root;
	if (!anchor) return;

	function enter(event: PointerEvent) {
		if (event.pointerType !== "mouse") return;
		hovered = true;
		dismissed = false;
	}
	function leave() {
		hovered = false;
	}

	anchor.addEventListener("pointerenter", enter);
	anchor.addEventListener("pointerleave", leave);
	return () => {
		anchor.removeEventListener("pointerenter", enter);
		anchor.removeEventListener("pointerleave", leave);
	};
});

$effect(() => {
	if (!open || !root || !bubble) return;
	const anchor = root;
	const tip = bubble;
	const viewport = window.visualViewport;

	// A bubble inside a scrollable panel is clipped at the panel's padding box.
	const clips: {
		parent: HTMLElement;
		horizontal: boolean;
		vertical: boolean;
	}[] = [];
	for (
		let parent = anchor.parentElement;
		parent && parent !== document.documentElement;
		parent = parent.parentElement
	) {
		const style = getComputedStyle(parent);
		const horizontal = /^(auto|scroll|hidden|clip|overlay)$/.test(
			style.overflowX,
		);
		const vertical = /^(auto|scroll|hidden|clip|overlay)$/.test(
			style.overflowY,
		);
		if (horizontal || vertical) clips.push({ parent, horizontal, vertical });
	}

	function place() {
		tip.style.removeProperty("--tip-dx");
		tip.classList.remove("tooltip-bubble--above");
		// DOM bounds are in viewport pixels even when the anchor is CSS-zoomed.
		const scale = tip.getBoundingClientRect().width / tip.offsetWidth || 1;
		let left = viewport?.offsetLeft ?? 0;
		let right =
			left + (viewport?.width ?? document.documentElement.clientWidth);
		let top = viewport?.offsetTop ?? 0;
		let bottom =
			top + (viewport?.height ?? document.documentElement.clientHeight);
		for (const { parent, horizontal, vertical } of clips) {
			const box = parent.getBoundingClientRect();
			if (horizontal) {
				const scaleX = box.width / parent.offsetWidth || 1;
				const start = box.left + parent.clientLeft * scaleX;
				left = Math.max(left, start);
				right = Math.min(right, start + parent.clientWidth * scaleX);
			}
			if (vertical) {
				const scaleY = box.height / parent.offsetHeight || 1;
				const start = box.top + parent.clientTop * scaleY;
				top = Math.max(top, start);
				bottom = Math.min(bottom, start + parent.clientHeight * scaleY);
			}
		}
		const gutter = 8;
		tip.style.setProperty(
			"--tip-viewport-w",
			`${Math.max(1, right - left - 2 * gutter) / scale}px`,
		);
		const rect = tip.getBoundingClientRect();
		const x = Math.max(
			left + gutter,
			Math.min(rect.left, right - gutter - rect.width),
		);
		tip.style.setProperty("--tip-dx", `${(x - rect.left) / scale}px`);
		if (
			rect.bottom > bottom - gutter &&
			anchor.getBoundingClientRect().top - top > rect.height + gutter
		) {
			tip.classList.add("tooltip-bubble--above");
		}
	}

	function onOutsidePointer(event: PointerEvent) {
		if (!event.composedPath().includes(anchor)) dismiss();
	}

	function onEscape(event: KeyboardEvent) {
		if (event.key !== "Escape") return;
		event.stopPropagation();
		dismiss();
	}

	place();
	window.addEventListener("scroll", place, true);
	window.addEventListener("resize", place);
	viewport?.addEventListener("resize", place);
	viewport?.addEventListener("scroll", place);
	window.addEventListener("pointerdown", onOutsidePointer, true);
	window.addEventListener("keydown", onEscape, true);
	return () => {
		window.removeEventListener("scroll", place, true);
		window.removeEventListener("resize", place);
		viewport?.removeEventListener("resize", place);
		viewport?.removeEventListener("scroll", place);
		window.removeEventListener("pointerdown", onOutsidePointer, true);
		window.removeEventListener("keydown", onEscape, true);
	};
});
</script>

<span
	bind:this={root}
	class="tooltip"
	class:tooltip--open={open}
>
	<button
		type="button"
		class="btn-icon-bare tooltip-trigger"
		aria-label={label ?? text}
		aria-describedby={open ? tooltipId : undefined}
		aria-expanded={open}
		onpointerdown={(event) => { touch = event.pointerType !== "mouse"; }}
		onpointercancel={() => { touch = false; }}
		onfocus={() => {
			if (touch) return;
			focused = true;
			dismissed = false;
		}}
		onblur={() => {
			focused = false;
			tapped = false;
			touch = false;
		}}
		onclick={(event) => {
			const wasTouch = touch;
			touch = false;
			if (!wasTouch && event.detail > 0) return;
			if (tapped) {
				dismiss();
			} else {
				tapped = true;
				dismissed = false;
			}
		}}
	>
		<Icon size={size} strokeWidth={2.1} aria-hidden="true" />
	</button>
	<span
		bind:this={bubble}
		id={tooltipId}
		role="tooltip"
		aria-hidden={!open}
		class="tooltip-bubble"
		class:tooltip-bubble--rich={children}
	>
		{#if children}
			{@render children()}
		{:else}
			{text}
		{/if}
	</span>
</span>
