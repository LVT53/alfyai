<script module lang="ts">
import { fade, scale } from "svelte/transition";
import { writable } from "svelte/store";
import { createFocusTrapStack } from "$lib/utils/focus-trap";
import {
	MOTION_DURATION,
	MOTION_EASE,
	reducedMotionAware,
} from "$lib/utils/motion";

// Backdrop/panel transitions, wrapped once per module (not per instance) so
// every DialogShell shares the same reduced-motion-aware functions — mirrors
// MessageArea/ThinkingBlock/Toast. Exported so DialogShell.test.ts can assert
// directly that they collapse to an instant, zero-duration transition under
// prefers-reduced-motion instead of only inferring it from rendered markup.
// See motion.ts: Svelte's `css` transitions interpolate styles directly,
// which the app-wide CSS reduced-motion override (app.css) cannot reach.
export const backdropFade = reducedMotionAware(fade);
export const panelScale = reducedMotionAware(scale);
// A sheet enters from fully below the viewport regardless of its height.
export const panelSlide = reducedMotionAware(
	(
		_node: Element,
		{ duration, easing }: { duration: number; easing?: (t: number) => number },
	) => ({
		duration,
		easing,
		css: (_t: number, u: number) => `transform: translateY(${u * 100}%)`,
	}),
);

// Mount-order stack of currently-open DialogShell instances. The topmost
// dialog is whichever registered last. Nested dialogs (e.g. a ConfirmDialog
// rendered as a DOM *sibling* of its parent modal) each mount their own
// window keydown listener, so a containment/descendant check cannot tell
// which one owns an Escape press. This shared stack lets every instance ask
// "am I the topmost?" so a single Escape closes only the top layer.
//
// Backed by the same stack primitive src/lib/utils/focus-trap.ts hands to
// every migrated trap, but kept as its OWN instance here rather than a
// shared default: every dialog that is not a DialogShell but nests inside or
// beside one (CampaignModal, ImageLightbox,
// the artifact popovers and drawers)
// imports these three functions directly to join this exact stack, so this
// module-level singleton has to stay the one source of truth for "is a dialog
// topmost" — moving it elsewhere would fork the stack and let a DialogShell
// and one of those dialogs fight over focus again.
const dialogStack = createFocusTrapStack();
const activeDialog = writable<symbol | undefined>();

// The page's scroll lock belongs to the stack, not to the dialog that took it.
// The first DialogShell on an empty stack locks the page; it is released when
// the stack is empty again, whichever layer is the last one out. A layer that
// is not a DialogShell can outlive the dialog it sits over (the document panel
// over a project's Files dialog, when the whole page goes away under both: a
// browser Back with them open), and releasing only in the dialog's own teardown
// left the page locked for good.
let pageScrollLocked = false;

function lockPageScroll(): void {
	document.body.style.overflow = "hidden";
	pageScrollLocked = true;
}

export function registerDialog(id: symbol): void {
	dialogStack.register(id);
	activeDialog.set(dialogStack.top());
}

export function deregisterDialog(id: symbol): void {
	dialogStack.deregister(id);
	activeDialog.set(dialogStack.top());
	if (pageScrollLocked && dialogStack.size() === 0) {
		document.body.style.overflow = "";
		pageScrollLocked = false;
	}
}

export function isTopmostDialog(id: symbol): boolean {
	return dialogStack.isTopmost(id);
}

/**
 * Whether ANY dialog/popover/sheet on this shared stack is currently open —
 * for a host that owns its OWN window-level Escape handling (e.g.
 * `DocumentWorkspace.svelte`'s expanded-panel close, or the composer's "+"
 * menu, which the model guide opens above) and needs to defer to
 * whichever layer is actually on top rather than fight over the same
 * keypress. A window keydown listener mounted before the stack's first
 * entry runs BEFORE it on the same event (registration order), so checking
 * `event.defaultPrevented` alone is not enough — the popover's own
 * `preventDefault()` has not run yet by the time an earlier-registered
 * listener sees the event. Checking this instead is order-independent.
 */
export function hasOpenDialog(): boolean {
	return dialogStack.size() > 0;
}
</script>

<script lang="ts">
import { X } from "@lucide/svelte";
import { onMount, onDestroy } from "svelte";
import type { Snippet } from "svelte";
import { t } from "$lib/i18n";
import { focusTrap } from "$lib/utils/focus-trap";
import {
	type DialogPresentation,
	isPhoneViewport,
	resolveDialogPresentation,
	watchPhoneViewport,
} from "$lib/utils/viewport.svelte";
import { portalToBody } from "$lib/utils/portal";

let {
	title,
	description,
	onClose,
	children,
	maxWidthClass = "max-w-[480px]",
	zIndexClass,
	// Opt-in full-screen overlay mode: edge-to-edge on mobile, still a
	// near-viewport-filling sheet (not width-capped) on wider screens, so it
	// reads as "full screen" rather than "a bigger dialog". Overrides
	// maxWidthClass/height when set; everything else (focus trap, Esc,
	// backdrop) is unchanged. Not currently used by any Connections surface —
	// the Connection Detail modal used this in an earlier iteration (ADR 0044
	// Decision 3) but was revised to the standard centered mode (R3-fix #8);
	// kept as a general DialogShell capability for future full-screen needs.
	fullScreen = false,
	// Opt-in: keep the accessible name (aria-labelledby still points at it)
	// but let the dialog's own content draw the visible heading. Used by the
	// Connections dialogs, whose headers pair the title with a provider mark,
	// an account line and a status word — rendering the shell's own <h2> above
	// that would print the same words twice.
	titleVisuallyHidden = false,
	// Phone presentation (everyday redesign — the MobileSheets board). Below
	// 640px a dialog can stop being a centred panel and become a bottom
	// sheet: it starts at the thumb, it keeps the page visible behind it, and
	// it is dismissible three ways — the grabber, a tap on the dimmed page,
	// or the footer's negative button.
	//
	//   "centered"  — unchanged; a centred panel at every width. The default,
	//                 so no existing dialog changes shape until its owner
	//                 opts in.
	//   "sheet"     — a bottom sheet on phones, centred panel on larger viewports.
	//   "fullSheet" — a sheet that fills the screen under a 30px lip, for
	//                 pickers whose list has its own scroll. Still a sheet:
	//                 same grabber, same three dismissals.
	//
	// Short touch landscape viewports also use the sheet.
	phonePresentation = "centered",
	// Optional footer, rendered below a hairline at the foot of the panel.
	// The redesign's one rule for a dialog's buttons is negative LEFT,
	// positive RIGHT — so the shell lays the footer out (the consumer writes
	// its buttons in that order) and, on a phone, every direct button child
	// grows to an equal-width, full-height 44px target.
	footer,
	// A layer sits over this dialog that is not later in the document: the
	// document panel opened from a project's Files dialog stays where its page
	// put it, while every other layer (a DialogShell, a popover, a lightbox) is
	// appended to <body> after the dialog it covers. Assistive technology picks
	// the modal layer by document order, so the dialog under such a layer
	// stops claiming to be modal until the layer is gone and the layer above
	// is the one modal. A host with such a layer says so here.
	covered = false,
	concealed = false,
	// Opt-in for a centred dialog with a scrollable body and fixed footer.
	scrollPanel = false,
	// A long list can scroll under its title and description.
	fixedHeader = false,
	showClose = false,
}: {
	title: string;
	description?: string;
	onClose?: () => void;
	children: Snippet;
	maxWidthClass?: string;
	zIndexClass?: string;
	fullScreen?: boolean;
	titleVisuallyHidden?: boolean;
	phonePresentation?: DialogPresentation;
	footer?: Snippet;
	covered?: boolean;
	/** Keep a replaced dialog mounted so the picker can return focus to its opener. */
	concealed?: boolean;
	scrollPanel?: boolean;
	fixedHeader?: boolean;
	showClose?: boolean;
} = $props();

const dialogId = Symbol("dialog-shell");

// `aria-labelledby` has to point at THIS dialog's title. A constant id is
// correct while one dialog is open and wrong the moment one dialog opens
// another: both point at the same element, so the nested dialog resolves to
// whichever title came first in the document and announces itself by the name
// of the dialog underneath it. `$props.id()` is unique per instance and stable
// across SSR and hydration, which a module-level counter is not.
const titleId = $props.id();

const descriptionId = `${titleId}-description`;
let layer = $state<HTMLDivElement>();
let panel = $state<HTMLDivElement>();
let isPhone = $state(isPhoneViewport());
const shortLandscape =
	typeof window === "undefined"
		? undefined
		: window.matchMedia?.(
				"(pointer: coarse) and (orientation: landscape) and (max-height: 480px)",
			);
let shortTouchLandscape = $state(shortLandscape?.matches ?? false);
let presentation = $derived(
	resolveDialogPresentation(phonePresentation, isPhone || shortTouchLandscape),
);
let isSheet = $derived(presentation !== "centered");
let scrollBody = $derived(scrollPanel || isSheet);
let isModal = $derived(!covered && (!$activeDialog || $activeDialog === dialogId));
let panelTransition = $derived(isSheet ? panelSlide : panelScale);
let panelIntro = $derived({
	duration: isSheet ? MOTION_DURATION.emphasis : MOTION_DURATION.standard,
	easing: isSheet ? MOTION_EASE.emphasis : MOTION_EASE.out,
	start: 0.95,
});
let panelOutro = $derived({
	duration: isSheet ? MOTION_DURATION.standard : MOTION_DURATION.micro,
	easing: MOTION_EASE.in,
	start: 0.95,
});

$effect(() => {
	const node = layer;
	if (!isSheet || !node) return;
	const viewport = window.visualViewport;
	const measure = () => {
		const zoom = node.currentCSSZoom || 1;
		const height = viewport?.height ?? window.innerHeight;
		const bottom = window.innerHeight - height - (viewport?.offsetTop ?? 0);
		const width = viewport?.width ?? window.innerWidth;
		const left = viewport?.offsetLeft ?? 0;
		node.style.setProperty("--dialog-visible-height", `${height / zoom}px`);
		node.style.setProperty("--dialog-visible-bottom", `${Math.max(0, bottom) / zoom}px`);
		node.style.setProperty("--dialog-visible-width", `${width / zoom}px`);
		node.style.setProperty("--dialog-visible-left", `${left / zoom}px`);
	};
	measure();
	window.addEventListener("resize", measure);
	viewport?.addEventListener("resize", measure);
	viewport?.addEventListener("scroll", measure);
	return () => {
		window.removeEventListener("resize", measure);
		viewport?.removeEventListener("resize", measure);
		viewport?.removeEventListener("scroll", measure);
	};
});

// Tab/Shift+Tab wrapping, the "focus escaped -> pull back to the first
// element" rule, and the topmost-only gate all live in the shared utility
// now (src/lib/utils/focus-trap.ts) — DialogShell's algorithm was the
// original source of that code. `dialogFocusTrap` below is attached to the
// dialog panel in the markup; only the Escape close (which needs `onClose`)
// and the body-scroll lock (a DialogShell-only concern, not a focus-trap
// one) stay here.
const dialogFocusTrap = focusTrap({
	isTopmost: () => isTopmostDialog(dialogId),
	onEscape: (e) => {
		// Only the topmost dialog owns Escape. A dialog below the top returns
		// (via the `isTopmost` gate above) without touching the event so it
		// still reaches the topmost instance's listener (which may have been
		// registered *after* this one). The topmost instance stops immediate
		// propagation so a sibling/parent dialog's listener — and any other
		// window keydown handler — does not also react to the same press.
		e.preventDefault();
		e.stopImmediatePropagation();
		onClose?.();
	},
	// Move focus into the dialog on open so keyboard/Escape/Tab act on it
	// immediately instead of the trigger behind the backdrop. Deferred a tick
	// (the utility's default) so the dialog content (and any focusable child)
	// is mounted first. `skipIfAlreadyInside` covers a descendant that already
	// moved focus inside the dialog itself (e.g. ConfirmDialog's `$effect`
	// focuses its confirm button) so we don't override its target.
	focus: {
		skipIfAlreadyInside: true,
		target: () => (fixedHeader ? panel : undefined),
	},
	restoreFocusOnCleanup: true,
	preventScroll: true,
});

onMount(() => {
	registerDialog(dialogId);
	const stopWatchingViewport = watchPhoneViewport((phone) => {
		isPhone = phone;
	});
	const updateLandscape = (event: MediaQueryListEvent) => {
		shortTouchLandscape = event.matches;
	};
	shortLandscape?.addEventListener?.("change", updateLandscape);
	// Ref-count the body-scroll lock against the open-dialog stack: only the
	// FIRST dialog locks the page. A nested dialog registers while the page is
	// already locked, so re-setting overflow here would be redundant — and,
	// paired with the "last out unlocks" check in `deregisterDialog`, this stops
	// a nested dialog's close from clearing the lock while its parent is still open.
	if (dialogStack.size() === 1) {
		lockPageScroll();
	}
	return () => {
		stopWatchingViewport();
		shortLandscape?.removeEventListener?.("change", updateLandscape);
	};
});

onDestroy(() => {
	// Deregistering releases the page lock once the LAST layer is gone. A nested
	// dialog closing while its parent is still open must leave the page locked
	// behind the parent, and so must this one while a layer over it stays open.
	deregisterDialog(dialogId);
});

// A press on the scrim closes the dialog only if the dialog was the topmost
// layer when the press began. A layer over it (a popover, the document panel)
// can close on that same press, and the click that ends the press then arrives
// at the scrim with the dialog on top again: the press was the layer's, not
// the dialog's. Recorded in the capture phase, before any layer's own handler
// can react to the press. A click with no press behind it (a key on the
// focused scrim) is judged as the dialog is.
let layerAboveAtPress = false;

function notePress() {
	layerAboveAtPress = !isTopmostDialog(dialogId);
}

// The scrim is a button so a keyboard can reach it, but a press on it is not a reason to
// move the focus there: a layer that closed on this press (the document panel) has just
// handed the focus back to what opened it, and the dialog about to close or stay has its
// own.
function keepFocus(event: MouseEvent) {
	event.preventDefault();
}

function closeFromScrim(event: MouseEvent) {
	const layerAbove =
		event.detail > 0 ? layerAboveAtPress : !isTopmostDialog(dialogId);
	layerAboveAtPress = false;
	if (!layerAbove) onClose?.();
}
</script>

<div
  bind:this={layer}
  class={['layer', zIndexClass]}
  style:visibility={concealed ? 'hidden' : undefined}
  inert={concealed}
  data-presentation={presentation}
  use:portalToBody
>
  <div class="layer-stage">
    <button
      type="button"
      class="scrim"
      aria-label={$t('common.close')}
      onpointerdowncapture={notePress}
      onmousedown={keepFocus}
      onclick={closeFromScrim}
      in:backdropFade={{ duration: MOTION_DURATION.standard, easing: MOTION_EASE.out }}
      out:backdropFade={{ duration: isSheet ? MOTION_DURATION.standard : MOTION_DURATION.micro, easing: MOTION_EASE.in }}
    ></button>

    <div
      bind:this={panel}
      {@attach dialogFocusTrap}
      role="dialog"
      aria-modal={isModal}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      tabindex="-1"
      class={[
        'dialog',
        !isSheet && !fullScreen && maxWidthClass,
        scrollBody && 'dialog--sheet',
        presentation === 'fullSheet' && 'dialog--full',
        fullScreen && 'dialog--fullscreen',
      ]}
      in:panelTransition={panelIntro}
      out:panelTransition={panelOutro}
    >
      {#if isSheet}
        <button
          type="button"
          class="sheet-grabber"
          data-testid="dialog-sheet-grabber"
          aria-label={$t('common.close')}
          onclick={() => onClose?.()}
        ></button>
      {/if}
      {#snippet heading()}
        <h2 id={titleId} class={titleVisuallyHidden ? 'sr-only' : 'dialog-title'}>{title}</h2>
        {#if description}
          <p id={descriptionId} class="dialog-desc">{description}</p>
        {/if}
      {/snippet}
      {#if fixedHeader}
        <header class="dialog-heading" class:dialog-heading--actions={showClose}>
          <div>{@render heading()}</div>
          {#if showClose}
            <button type="button" class="btn-icon-bare btn-touch" aria-label={$t('common.close')} disabled={!onClose} onclick={onClose}><X aria-hidden="true" size={18}/></button>
          {/if}
        </header>
      {/if}
      <div class="dialog-main">
        {#if !fixedHeader}{@render heading()}{/if}
        {@render children()}
      </div>
      {#if footer}
        <div class="dialog-footer" data-testid="dialog-shell-footer">
          {@render footer()}
        </div>
      {/if}
    </div>
  </div>
</div>
