<script lang="ts">
import { ChevronDown, ChevronRight, TriangleAlert } from "@lucide/svelte";
import { tick, untrack } from "svelte";
import { on } from "svelte/events";
import { fade } from "svelte/transition";
import { pushState, replaceState } from "$app/navigation";
import { page } from "$app/state";
import { spotlightTarget } from "$lib/actions/spotlight";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import { pendingSpotlight, spotlightRequest } from "$lib/stores/spotlight";
import { focusTrap } from "$lib/utils/focus-trap";
import { formatCountBadge } from "$lib/utils/format";
import {
	MOTION_DURATION,
	MOTION_EASE,
	reducedMotionAware,
	scrollWithMotion,
} from "$lib/utils/motion";
import { portalToBody } from "$lib/utils/portal";
import {
	deregisterDialog,
	isTopmostDialog,
	panelSlide,
	registerDialog,
} from "./DialogShell.svelte";
import {
	focusedSectionIndex,
	sectionAtScroll,
	sectionFromHash,
	type SectionIndexItem,
} from "./section-index";

let {
	items,
	mode,
	current = $bindable(""),
	ariaLabel,
	hash = mode === "scroll" ? "replace" : "push",
	scrollRoot,
	columnEl,
	onSelect,
}: {
	items: readonly SectionIndexItem[];
	mode: "scroll" | "switch";
	current?: string;
	ariaLabel: string;
	hash?: "replace" | "push" | "none";
	scrollRoot?: HTMLElement;
	columnEl?: HTMLElement;
	onSelect?: (id: string) => void | Promise<void>;
} = $props();

const sheetId = $props.id();
const layerId = Symbol("section-index");
const scrimFade = reducedMotionAware(fade);
let nav = $state<HTMLElement>();
let trigger = $state<HTMLButtonElement>();
let sheet = $state<HTMLElement>();
let list = $state<HTMLElement>();
let measured = $state(false);
let narrow = $state(false);
let open = $state(false);
let bounds = $state({ left: 0, top: 0, width: 0, height: 0 });
let scroller = $state<HTMLElement>();
let scrollDestination: number | undefined;
/** Ends the scroll the app is drawing toward a clicked row, while there is one. */
let stopScroll: (() => void) | undefined;
let initialSection: string | undefined;

let sectionIds = $derived(
	items.filter((item) => !leavesPage(item)).map((item) => item.id),
);
let selected = $derived(sectionIds.includes(current) ? current : sectionIds[0]);
let selectedLabel = $derived(
	items.find((item) => item.id === selected)?.label ?? ariaLabel,
);
let groups = $derived.by(() => {
	const runs: { group?: string; items: SectionIndexItem[] }[] = [];
	for (const item of items) {
		const previous = runs.at(-1);
		if (previous && previous.group === item.group) previous.items.push(item);
		else runs.push({ group: item.group, items: [item] });
	}
	return runs;
});

function rootSections(): HTMLElement[] {
	const layout = nav?.closest(".section-layout") ?? nav?.parentElement;
	return Array.from(
		layout?.querySelectorAll<HTMLElement>("[data-section]") ?? [],
	);
}

function leavesPage(item: SectionIndexItem): boolean {
	if (!item.href) return false;
	const base = page.url;
	if (!base)
		return !rootSections().some(
			(section) => section.dataset.section === item.id,
		);
	const destination = new URL(item.href, base);
	if (
		destination.origin !== base.origin ||
		destination.pathname !== base.pathname
	)
		return true;
	const selectsPane =
		mode === "switch" &&
		Boolean(onSelect) &&
		sectionFromHash(destination.hash, [item.id]);
	return (
		!selectsPane &&
		!rootSections().some((section) => section.dataset.section === item.id)
	);
}

$effect(() => {
	const root =
		columnEl ??
		nav?.closest<HTMLElement>("[data-page-column]") ??
		nav?.parentElement;
	if (!root) return;
	const measure = () => {
		const rect = root.getBoundingClientRect();
		const zoom = root.currentCSSZoom || 1;
		const viewport = window.visualViewport;
		const viewportTop = viewport?.offsetTop ?? 0;
		const viewportLeft = viewport?.offsetLeft ?? 0;
		const viewportBottom =
			viewportTop + (viewport?.height ?? window.innerHeight);
		const viewportRight = viewportLeft + (viewport?.width ?? window.innerWidth);
		const top = Math.max(rect.top, viewportTop);
		const left = Math.max(rect.left, viewportLeft);
		narrow =
			(rect.width || root.clientWidth) / zoom > 0 &&
			(rect.width || root.clientWidth) / zoom < 640;
		if (!narrow) open = false;
		const bodyZoom = document.body.currentCSSZoom || 1;
		bounds = {
			left: left / bodyZoom,
			top: top / bodyZoom,
			width: Math.max(0, Math.min(rect.right, viewportRight) - left) / bodyZoom,
			height:
				Math.max(0, Math.min(rect.bottom, viewportBottom) - top) / bodyZoom,
		};
		measured = true;
	};
	const observer =
		typeof ResizeObserver === "undefined"
			? undefined
			: new ResizeObserver(measure);
	observer?.observe(root);
	measure();
	window.addEventListener("resize", measure);
	window.addEventListener("scroll", measure, true);
	window.visualViewport?.addEventListener("resize", measure);
	window.visualViewport?.addEventListener("scroll", measure);
	return () => {
		observer?.disconnect();
		window.removeEventListener("resize", measure);
		window.removeEventListener("scroll", measure, true);
		window.visualViewport?.removeEventListener("resize", measure);
		window.visualViewport?.removeEventListener("scroll", measure);
	};
});

$effect(() => {
	if (!nav) return;
	if (scrollRoot) {
		scroller = scrollRoot;
		return;
	}
	scroller = undefined;
	for (
		let ancestor = nav.parentElement;
		ancestor && ancestor !== document.body;
		ancestor = ancestor.parentElement
	) {
		if (
			["auto", "scroll", "overlay"].includes(
				getComputedStyle(ancestor).overflowY,
			)
		) {
			scroller = ancestor;
			return;
		}
	}
});

function scrollGeometry() {
	const element = scroller ?? document.documentElement;
	return {
		element,
		y: scroller?.scrollTop ?? window.scrollY,
		top: scroller?.getBoundingClientRect().top ?? 0,
		zoom: element.currentCSSZoom || 1,
	};
}

function scrollOffset() {
	return narrow ? (nav?.offsetHeight ?? 0) + 12 : 24;
}

$effect(() => {
	if (!narrow || !scroller || !nav) return;
	const root = scroller;
	const index = nav;
	function revealKeyboardFocus(event: FocusEvent) {
		const target = event.target;
		if (
			!(target instanceof HTMLElement) ||
			!target.matches(":focus-visible") ||
			!target.closest("[data-section]") ||
			index.contains(target)
		)
			return;
		const row = target.getBoundingClientRect();
		const bar = index.getBoundingClientRect();
		if (
			row.top < bar.bottom &&
			row.bottom > bar.top &&
			row.left < bar.right &&
			row.right > bar.left
		) {
			root.scrollBy({
				top: (row.top - bar.bottom) / (root.currentCSSZoom || 1) - 4,
				behavior: "instant",
			});
		}
	}
	root.addEventListener("focusin", revealKeyboardFocus);
	return () => root.removeEventListener("focusin", revealKeyboardFocus);
});

function trackScroll() {
	const { element, y, top, zoom } = scrollGeometry();
	if (scrollDestination !== undefined && Math.abs(y - scrollDestination) > 2)
		return;
	scrollDestination = undefined;
	if (!element.clientHeight) return;
	const sections = rootSections()
		.filter(
			(section) =>
				section.dataset.section && sectionIds.includes(section.dataset.section),
		)
		.map((section) => ({
			id: section.dataset.section ?? "",
			top: (section.getBoundingClientRect().top - top) / zoom,
		}));
	const next = sectionAtScroll(
		sections,
		scrollOffset() + 8,
		y > 0 && y + element.clientHeight >= element.scrollHeight - 2,
	);
	if (next) current = next;
}

$effect(() => {
	if (!nav || mode !== "scroll") return;
	const target = scroller ?? window;
	const handleInterruptedScroll = () => {
		scrollDestination = undefined;
	};
	const interrupts = ["wheel", "pointerdown", "keydown"] as const;
	const settle = () => {
		// The scroll the app draws is one move to the browser, and each frame of it may end
		// with a `scrollend`: only its own end says it has arrived.
		if (stopScroll) return;
		scrollDestination = undefined;
		trackScroll();
	};
	target.addEventListener("scroll", trackScroll, { passive: true });
	target.addEventListener("scrollend", settle);
	for (const event of interrupts)
		target.addEventListener(event, handleInterruptedScroll, {
			passive: true,
			capture: true,
		});
	return () => {
		target.removeEventListener("scroll", trackScroll);
		target.removeEventListener("scrollend", settle);
		for (const event of interrupts)
			target.removeEventListener(event, handleInterruptedScroll, true);
	};
});

function scrollToSection(id: string, smooth: boolean) {
	const target = rootSections().find(
		(section) => section.dataset.section === id,
	);
	if (!target || target.hidden) return;
	const { element, y, top, zoom } = scrollGeometry();
	const position = Math.max(
		0,
		Math.min(
			element.scrollHeight - element.clientHeight,
			y + (target.getBoundingClientRect().top - top) / zoom - scrollOffset(),
		),
	);
	if (mode === "switch" && y <= position) return;
	stopScroll?.();
	if (mode === "scroll" && smooth) {
		// The kit's own motion, drawn by the app (instant under reduced motion), not the
		// browser's `behavior: "smooth"`, which jumps where the browser has its scrolling
		// animations off. The index keeps the clicked row selected until it arrives.
		scrollDestination = position;
		// Reduced motion and a scroll of no distance arrive at once, before the handle is back.
		let arrived = false;
		const stop = scrollWithMotion(scroller ?? window, position, {
			onEnd: () => {
				arrived = true;
				stopScroll = undefined;
				scrollDestination = undefined;
				trackScroll();
			},
		});
		if (!arrived) stopScroll = stop;
	} else {
		scrollDestination = undefined;
		(scroller ?? window).scrollTo?.({ top: position, behavior: "instant" });
	}
}

async function select(id: string, source: "link" | "history") {
	const changed = selected !== id;
	current = id;
	if (source === "link" && hash !== "none") {
		const url = new URL(window.location.href);
		url.hash = encodeURIComponent(id);
		if (url.href !== window.location.href) {
			(hash === "push" ? pushState : replaceState)(url, page.state);
		}
	}
	if (source === "link" || changed) await onSelect?.(id);
	await tick();
	scrollToSection(id, source === "link");
}

function restoreHash() {
	if (hash === "none") return;
	const id = sectionFromHash(window.location.hash, sectionIds);
	if (id) void select(id, "history");
	else if (mode === "switch" && initialSection)
		void select(initialSection, "history");
	else trackScroll();
}

$effect(() => {
	if (!measured) return;
	return untrack(() => {
		initialSection = selected;
		restoreHash();
		// During hydration font metrics and the mounted sections can change height
		// after the browser has already placed the fragment.
		if (
			mode !== "scroll" ||
			hash === "none" ||
			typeof ResizeObserver === "undefined"
		)
			return;
		const id = sectionFromHash(window.location.hash, sectionIds);
		const sections = rootSections();
		const destination = sections.findIndex(
			(section) => section.dataset.section === id,
		);
		if (!id || destination < 0) return;
		const interactions = new AbortController();
		const observer = new ResizeObserver(() => {
			if (!interactions.signal.aborted && window.location.hash === `#${id}`) {
				scrollToSection(id, false);
			}
		});
		for (const section of sections.slice(0, destination + 1))
			observer.observe(section);
		const stop = () => {
			observer.disconnect();
			interactions.abort();
		};
		for (const event of [
			"pointerdown",
			"wheel",
			"keydown",
			"hashchange",
			"popstate",
		]) {
			window.addEventListener(event, stop, {
				capture: true,
				passive: true,
				signal: interactions.signal,
			});
		}
		return stop;
	});
});

$effect(() => {
	// Keep the row visible inside the index without scrolling the page behind it.
	const viewport = list;
	if (!viewport || !selected) return;
	const row = viewport.querySelector('[aria-current="true"]');
	if (!row) return;
	const item = row.getBoundingClientRect();
	const frame = viewport.getBoundingClientRect();
	const zoom = viewport.currentCSSZoom || 1;
	if (item.top < frame.top) viewport.scrollTop -= (frame.top - item.top) / zoom;
	else if (item.bottom > frame.bottom)
		viewport.scrollTop += (item.bottom - frame.bottom) / zoom;
});

$effect(() => {
	const pending = pendingSpotlight($spotlightRequest);
	if (
		measured &&
		narrow &&
		pending &&
		items.some((item) => item.spotlight === pending)
	)
		open = true;
});

function dismiss() {
	open = false;
	trigger?.focus({ preventScroll: true });
}

$effect(() => {
	const surface = sheet;
	if (!open || !surface) return;
	registerDialog(layerId);
	const stop = focusTrap({
		isTopmost: () => open && isTopmostDialog(layerId),
		onEscape: (event) => {
			event.preventDefault();
			event.stopImmediatePropagation();
			dismiss();
		},
		focus: {
			target: () => surface.querySelector<HTMLElement>('[aria-current="true"]'),
		},
	})(surface);
	return () => {
		stop?.();
		deregisterDialog(layerId);
		if (!narrow && surface.contains(document.activeElement)) {
			nav
				?.querySelector<HTMLElement>('[aria-current="true"]')
				?.focus({ preventScroll: true });
		}
	};
});

function handleClick(event: MouseEvent, item: SectionIndexItem) {
	if (
		event.button !== 0 ||
		event.metaKey ||
		event.ctrlKey ||
		event.shiftKey ||
		event.altKey ||
		event.defaultPrevented
	)
		return;
	if (open) dismiss();
	if (leavesPage(item)) return;
	event.preventDefault();
	void select(item.id, "link");
}

function handleKey(event: KeyboardEvent) {
	const links = Array.from(
		list?.querySelectorAll<HTMLAnchorElement>("a") ?? [],
	);
	const index = links.indexOf(event.currentTarget as HTMLAnchorElement);
	if (index < 0) return;
	const next = focusedSectionIndex(event.key, index, links.length);
	if (next === undefined) return;
	event.preventDefault();
	links[next]?.focus();
}
</script>

<svelte:window onhashchange={restoreHash} onpopstate={restoreHash} />

{#snippet link(item: SectionIndexItem)}
	{@const external = leavesPage(item)}
	{#if external}
		<div class="section-index-sep" role="separator"></div>
	{/if}
	<a
		class="section-index-item"
		class:section-index-indent={Boolean(item.group && !item.icon)}
		href={item.href ?? `#${encodeURIComponent(item.id)}`}
		aria-label={item.label}
		aria-describedby={[
			item.mark && `${sheetId}-mark-${item.id}`,
			item.count !== undefined && `${sheetId}-count-${item.id}`,
		]
			.filter(Boolean)
			.join(" ") || undefined}
		aria-current={item.id === selected ? "true" : undefined}
		data-testid={item.testId}
		use:spotlightTarget={measured ? item.spotlight : undefined}
		{@attach (anchor) => on(anchor, "click", (event) => handleClick(event, item))}
		{@attach (anchor) => on(anchor, "keydown", handleKey)}
	>
		{#if item.icon}<item.icon size={18} strokeWidth={1.9} aria-hidden="true" />{/if}
		<span class="section-index-label" title={item.label}>{item.label}</span>
		{#if item.mark}
			<span class="section-index-mark" aria-hidden="true" title={item.mark}><TriangleAlert size={16} strokeWidth={2} /></span>
			<span class="sr-only" id={`${sheetId}-mark-${item.id}`}>{item.mark}</span>
		{/if}
		{#if item.count !== undefined}
			{@const exact = new Intl.NumberFormat($uiLanguage).format(item.count)}
			<span class="section-index-count" aria-hidden="true" title={exact}>{formatCountBadge(item.count)}</span>
			<span class="sr-only" id={`${sheetId}-count-${item.id}`}>{exact}</span>
		{/if}
		{#if external}<ChevronRight size={16} strokeWidth={2} aria-hidden="true" />{/if}
	</a>
{/snippet}

{#snippet rows()}
	{#each groups as group, index (index)}
		{#if group.group}
			<div class="section-index-group" role="group" aria-label={group.group}>
				<div class="section-index-group-label" aria-hidden="true">{group.group}</div>
				{#each group.items as item (item.id)}{@render link(item)}{/each}
			</div>
		{:else}
			{#each group.items as item (item.id)}{@render link(item)}{/each}
		{/if}
	{/each}
{/snippet}

<nav
	class="section-index"
	data-mode={mode}
	data-section-index-compact={narrow ? "" : undefined}
	aria-label={ariaLabel}
	bind:this={nav}
>
	{#if narrow}
		<button
			type="button"
			class="section-index-current"
			aria-haspopup="dialog"
			aria-expanded={open}
			aria-controls={open ? sheetId : undefined}
			bind:this={trigger}
			onclick={() => (open = true)}
		>
			<span class="section-index-label" title={selectedLabel}>{selectedLabel}</span>
			<ChevronDown size={18} strokeWidth={2} aria-hidden="true" />
		</button>
	{:else}
		<div class="section-index-list" bind:this={list}>
			{@render rows()}
		</div>
	{/if}
</nav>

{#if open && narrow}
	<div
		class="section-index-layer"
		style:left={`${bounds.left}px`}
		style:top={`${bounds.top}px`}
		style:width={`${bounds.width}px`}
		style:height={`${bounds.height}px`}
		inert={!open}
		use:portalToBody
	>
		<button
			type="button"
			class="section-index-scrim"
			aria-label={$t("common.close")}
			tabindex="-1"
			{@attach (button) => on(button, "click", dismiss)}
			in:scrimFade={{ duration: MOTION_DURATION.standard, easing: MOTION_EASE.out }}
			out:scrimFade={{ duration: MOTION_DURATION.micro, easing: MOTION_EASE.in }}
		></button>
		<div
			role="dialog"
			aria-label={$t("sectionIndex.sheetTitle")}
			aria-modal="true"
			id={sheetId}
			class="section-index-sheet"
			bind:this={sheet}
			in:panelSlide={{ duration: MOTION_DURATION.emphasis, easing: MOTION_EASE.emphasis }}
			out:panelSlide={{ duration: MOTION_DURATION.standard, easing: MOTION_EASE.in }}
		>
			<button type="button" class="sheet-grabber" aria-label={$t("common.close")} {@attach (button) => on(button, "click", dismiss)}></button>
			<div class="section-index-list" bind:this={list}>
				{@render rows()}
			</div>
		</div>
	</div>
{/if}
