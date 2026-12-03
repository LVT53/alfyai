<script lang="ts">
import { untrack, type Snippet } from "svelte";
import { fade } from "svelte/transition";
import { followAnchor } from "$lib/components/chat/anchored-popup";
import { focusTrap, getFocusableElements } from "$lib/utils/focus-trap";
import {
	MOTION_DURATION,
	MOTION_EASE,
	reducedMotionAware,
} from "$lib/utils/motion";
import { t } from "$lib/i18n";
import { portalToBody } from "$lib/utils/portal";
import { isPhoneViewport, viewportTier } from "$lib/utils/viewport.svelte";
import {
	deregisterDialog,
	isTopmostDialog,
	registerDialog,
} from "./DialogShell.svelte";

let {
	open,
	trigger,
	embedded = false,
	horizontalKeys = false,
	onNavigate,
	keepOpenOnTarget,
	dismissOnPress = false,
	testId,
	scrimTestId,
	grabberTestId,
	panel = $bindable<HTMLDivElement>(),
	label,
	onClose,
	children,
	align = "start",
	side = "below",
	point,
	last = false,
	focusOnOpen = true,
	parentMenu,
	onCloseBranch,
	covered = false,
	variant = "menu",
	phonePresentation = "sheet",
	class: className = "",
}: {
	open: boolean;
	trigger?: HTMLElement | null;
	/** Use inside an existing popover that owns positioning, dismissal and focus return. */
	embedded?: boolean;
	horizontalKeys?: boolean;
	/** Optional keys for a menu with a grid of actions. Prevent default for keys it handles. */
	onNavigate?: (event: KeyboardEvent) => void;
	/** Related elements a menu branch owns outside its layer. */
	keepOpenOnTarget?: (target: EventTarget | null) => boolean;
	dismissOnPress?: boolean;
	testId?: string;
	scrimTestId?: string;
	grabberTestId?: string;
	panel?: HTMLDivElement;
	label: string;
	onClose: () => void;
	children: Snippet;
	align?: "start" | "end";
	side?: "above" | "below" | "right";
	point?: { x: number; y: number } | null;
	last?: boolean;
	focusOnOpen?: boolean;
	parentMenu?: boolean;
	onCloseBranch?: () => void;
	covered?: boolean;
	variant?: "menu" | "popover" | "tray";
	phonePresentation?: "sheet" | "anchored";
	class?: string;
} = $props();

const id = Symbol();
const itemSelector =
	'[role^="menuitem"]:not(:disabled):not([aria-disabled="true"])';
let phone = $state(false);
let layer = $state<HTMLDivElement>();
/** Set by a close the menu made itself: its keys and outside presses stop while it leaves. */
let dismissing = false;
/**
 * The exit plays even when the caller closes the menu by removing it, so a caller that opens it
 * again before the exit ends gets this same menu back (Svelte resumes the leaving branch, and
 * its intro starts again). The close is undone here, or the menu would come back hidden from
 * assistive technology and deaf to Escape and outside presses.
 */
function reopened() {
	const resumeFocus = dismissing && (focusOnOpen || sheet);
	dismissing = false;
	if (covered && sheet) return;
	layer?.removeAttribute("aria-hidden");
	if (resumeFocus && panel && isTopmostDialog(id)) {
		(initialFocusTarget(panel) ?? panel).focus({ preventScroll: true });
	}
}
/**
 * The trigger, or nothing once the state it comes from is gone. A caller that closes its menu
 * by clearing that state (`trigger={rowMenu.trigger}` with `rowMenu` set to null) removes the
 * menu, and the menu is still read while its exit plays: its follow loop and its outside
 * press must find no trigger then, not throw.
 */
function currentTrigger(): HTMLElement | null | undefined {
	try {
		return trigger;
	} catch {
		return null;
	}
}
const placedProperties = ["left", "top", "bottom", "max-height", "width"];
function clearPlacement(surface: HTMLElement) {
	for (const property of [
		...placedProperties,
		"--menu-viewport-w",
		"transform-origin",
	]) {
		surface.style.removeProperty(property);
	}
}
let sheet = $derived(
	phone && variant !== "tray" && phonePresentation === "sheet",
);

$effect.pre(() => {
	if (!open || embedded) return;
	const landscape = window.matchMedia?.(
		"(pointer: coarse) and (orientation: landscape) and (max-height: 480px)",
	);
	// Only switch the drawer to a sheet while a higher notice could cover
	// its anchored options. The desktop and unobstructed drawer still anchor.
	const drawer = currentTrigger()?.closest(
		"[data-sidebar-drawer], .menu--sheet",
	);
	const notices = drawer ? document.querySelector(".notice-layer") : null;
	const measure = () => {
		const noticeInDrawer =
			viewportTier() !== "desktop" && Boolean(notices?.firstElementChild);
		phone = isPhoneViewport() || Boolean(landscape?.matches) || noticeInDrawer;
	};
	const noticeChanges = notices ? new MutationObserver(measure) : null;
	if (notices) noticeChanges?.observe(notices, { childList: true });
	measure();
	window.addEventListener("resize", measure);
	landscape?.addEventListener?.("change", measure);
	return () => {
		noticeChanges?.disconnect();
		window.removeEventListener("resize", measure);
		landscape?.removeEventListener?.("change", measure);
	};
});

$effect(() => {
	const surface = panel;
	if (!open || embedded || !surface) return;
	if (sheet) {
		// The panel survives an open menu's switch between anchored and sheet:
		// the geometry the anchor gave it goes, and the sheet's own CSS takes over.
		clearPlacement(surface);
		const viewport = window.visualViewport;
		const wrapper = layer;
		const measure = () => {
			const height = viewport?.height ?? window.innerHeight;
			const top = viewport?.offsetTop ?? 0;
			const left = viewport?.offsetLeft ?? 0;
			const width = viewport?.width ?? window.innerWidth;
			const zoom = surface.currentCSSZoom || 1;
			wrapper?.style.setProperty("--sheet-height", `${height / zoom}px`);
			wrapper?.style.setProperty(
				"--sheet-bottom",
				`${Math.max(0, window.innerHeight - height - top) / zoom}px`,
			);
			wrapper?.style.setProperty("--sheet-left", `${left / zoom}px`);
			wrapper?.style.setProperty("--sheet-width", `${width / zoom}px`);
		};
		measure();
		viewport?.addEventListener("resize", measure);
		viewport?.addEventListener("scroll", measure);
		window.addEventListener("resize", measure);
		return () => {
			viewport?.removeEventListener("resize", measure);
			viewport?.removeEventListener("scroll", measure);
			window.removeEventListener("resize", measure);
		};
	}
	const origin = point;
	const placement = document.createElement("div").style;
	// Not undone when this run ends, and not by a teardown at all: a teardown
	// reads the values from before the change that ends the run, so it takes the
	// geometry off a menu that is only closing, and the panel's exit plays at the
	// corner of the window. The next placement sets every one of these again, and
	// the sheet branch above clears them.
	return followAnchor({
		anchor: () =>
			origin
				? { getBoundingClientRect: () => new DOMRect(origin.x, origin.y) }
				: currentTrigger(),
		popup: surface,
		maxHeight: window.innerHeight,
		align,
		side: origin ? "point" : variant === "tray" ? "above" : side,
		width: variant === "tray" ? (rect) => rect.width : undefined,
		sideMargin: 12,
		visibleViewport: true,
		onPlace: (style) => {
			// followAnchor also owns the measured max-width and transform origin.
			placement.cssText = style;
			for (const property of placedProperties) {
				surface.style.setProperty(
					property,
					placement.getPropertyValue(property),
				);
			}
		},
	});
});

function moveFocus(event: KeyboardEvent, surface: HTMLElement) {
	if (
		event.defaultPrevented ||
		(event.target instanceof HTMLElement &&
			(event.target.matches("input,textarea,select") ||
				event.target.isContentEditable))
	)
		return;
	const rows = getFocusableElements(surface, itemSelector);
	if (rows.length === 0) return;
	const current = rows.indexOf(document.activeElement as HTMLElement);
	const down = (current + 1) % rows.length;
	const up = current <= 0 ? rows.length - 1 : current - 1;
	const offsets: Record<string, number> = {
		ArrowDown: down,
		ArrowUp: up,
		Home: 0,
		End: rows.length - 1,
	};
	const next =
		horizontalKeys && event.key === "ArrowRight"
			? down
			: horizontalKeys && event.key === "ArrowLeft"
				? up
				: offsets[event.key];
	if (typeof next !== "number") return;
	event.preventDefault();
	rows[next]?.focus();
}

function initialFocusTarget(surface: HTMLElement) {
	const targets = getFocusableElements(
		surface,
		variant === "popover" ? undefined : itemSelector,
	);
	const target = last ? targets.at(-1) : targets[0];
	if (target && surface.scrollHeight > surface.clientHeight) {
		const item = target.getBoundingClientRect();
		const bounds = surface.getBoundingClientRect();
		const zoom = surface.currentCSSZoom || 1;
		if (item.bottom > bounds.bottom)
			surface.scrollTop += (item.bottom - bounds.bottom) / zoom;
	}
	return target;
}

function dismiss() {
	currentTrigger()?.focus({ preventScroll: true });
	layer?.setAttribute("aria-hidden", "true");
	onClose();
}

$effect(() => {
	const surface = panel;
	const wrapper = layer;
	if (!open || embedded || !surface || !wrapper) return;
	if (!untrack(() => covered && sheet)) wrapper.removeAttribute("aria-hidden");
	registerDialog(id);
	dismissing = false;
	const topmost = () => !covered && !dismissing && open && isTopmostDialog(id);
	const trapTab = () => sheet || variant === "popover";
	const removeTrap = focusTrap({
		selector: untrack(() =>
			variant === "popover" ? undefined : `${itemSelector}, .menu-scrim`,
		),
		isTopmost: () => trapTab() && topmost(),
		preventScroll: true,
		focus: untrack(() => focusOnOpen || sheet)
			? {
					target: () => untrack(() => initialFocusTarget(surface)),
				}
			: undefined,
	})(wrapper);

	function onKeydown(event: KeyboardEvent) {
		if (!topmost() || event.defaultPrevented) return;
		onNavigate?.(event);
		if (event.defaultPrevented) return;
		if (event.key === "Escape" || (parentMenu && event.key === "ArrowLeft")) {
			event.preventDefault();
			event.stopImmediatePropagation();
			dismissing = true;
			dismiss();
			return;
		}
		if (variant === "popover") return;
		if (event.key === "Tab" && !sheet) {
			dismissing = true;
			dismiss();
			return;
		}
		const focused = document.activeElement;
		const fromTrigger =
			focused === currentTrigger() &&
			["ArrowDown", "ArrowUp"].includes(event.key);
		if (!surface?.contains(focused) && !fromTrigger) return;
		moveFocus(event, surface);
	}
	function onOutside(event: MouseEvent | TouchEvent) {
		if (!topmost() || keepOpenOnTarget?.(event.target)) return;
		const target = event.target as Node;
		if (surface?.contains(target) || currentTrigger()?.contains(target)) return;
		const parent = parentMenu
			? currentTrigger()?.closest('[role="menu"]')
			: null;
		if (parent && !parent.contains(target) && !sheet) {
			onCloseBranch?.();
			return;
		}
		if (
			surface?.contains(document.activeElement) ||
			document.activeElement === document.body ||
			sheet
		)
			dismiss();
		else onClose();
	}
	window.addEventListener("keydown", onKeydown, true);
	const outsideMouseEvent = untrack(() => dismissOnPress)
		? "mousedown"
		: "click";
	window.addEventListener(outsideMouseEvent, onOutside, true);
	if (outsideMouseEvent === "mousedown")
		window.addEventListener("touchstart", onOutside, true);
	return () => {
		window.removeEventListener("keydown", onKeydown, true);
		window.removeEventListener(outsideMouseEvent, onOutside, true);
		if (outsideMouseEvent === "mousedown")
			window.removeEventListener("touchstart", onOutside, true);
		if (typeof removeTrap === "function") removeTrap();
		deregisterDialog(id);
	};
});

const surfaceMotion = reducedMotionAware(
	(
		_node: Element,
		{ sheet, closing }: { sheet: boolean; closing: boolean },
	) => ({
		duration: closing
			? sheet
				? MOTION_DURATION.standard
				: MOTION_DURATION.micro
			: sheet
				? MOTION_DURATION.emphasis
				: MOTION_DURATION.standard,
		easing: closing ? MOTION_EASE.in : MOTION_EASE.out,
		css: (t: number, u: number) =>
			sheet
				? `transform:translateY(${u * 100}%)`
				: `opacity:${t};transform:scale(${1 - u * (closing ? 0.02 : 0.04)})`,
	}),
);
const scrimMotion = reducedMotionAware(fade);
</script>

{#if open && embedded}
	<div
		bind:this={panel}
		class={["menu", "menu--embedded", className]}
		role="menu"
		aria-label={label}
		data-testid={testId}
		tabindex="-1"
		onkeydown={(event) => {
			onNavigate?.(event);
			if (panel) moveFocus(event, panel);
		}}
	>
		{@render children()}
	</div>
{:else if open}
	<div class="menu-layer" bind:this={layer} use:portalToBody
		role={sheet ? 'dialog' : undefined}
		aria-modal={sheet && !covered ? true : undefined}
		aria-label={sheet ? label : undefined}
		aria-hidden={sheet && covered ? true : undefined}>

		{#if sheet}
			<button type="button" class="menu-scrim" class:menu-scrim--covered={covered} data-testid={scrimTestId} aria-label={$t('common.close')}
				in:scrimMotion|global={{ duration: MOTION_DURATION.standard }}
				out:scrimMotion|global={{ duration: MOTION_DURATION.micro }}
			></button>
		{/if}
		<div
			bind:this={panel}
			data-testid={testId}
			class={[variant === 'popover' ? 'popover' : 'menu', className]}
			class:menu--tray={variant === 'tray'}
			class:menu--sheet={sheet}
			role={variant === 'popover' ? (sheet ? undefined : 'dialog') : 'menu'}
			aria-label={variant !== 'popover' || !sheet ? label : undefined}
			tabindex="-1"
			onintrostart={reopened}
			in:surfaceMotion|global={{ sheet, closing: false }}
			out:surfaceMotion|global={{ sheet, closing: true }}
		>
			{#if sheet}
				{#if grabberTestId}
					<button type="button" class="menu-grabber" aria-label={$t('common.close')}
						data-testid={grabberTestId} onclick={dismiss}><span class="sheet-grabber"></span></button>
				{:else}
					<div class="sheet-grabber" aria-hidden="true"></div>
				{/if}
			{/if}
			{@render children()}
		</div>
	</div>
{/if}
