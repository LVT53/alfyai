<script lang="ts">
/** Shared Notes overlay. The caller owns the list and its state. */
import type { Snippet } from "svelte";
import { fly } from "svelte/transition";
import DialogShell, {
	deregisterDialog,
	isTopmostDialog,
	registerDialog,
} from "$lib/components/ui/DialogShell.svelte";
import { focusTrap } from "$lib/utils/focus-trap";
import { reducedMotionAware } from "$lib/utils/motion";

let {
	presentation,
	title,
	onClose,
	description,
	showSheetTitle = false,
	footer,
	children,
}: {
	/** "sheet" on phones (a `DialogShell`), "drawer" on a narrow desktop panel (redesign §3.2) — the caller already knows which from its own viewport/container-width tracking, so this component only ever renders ONE shape at a time. */
	presentation: "sheet" | "drawer";
	/** The surface's accessible name: the sheet's dialog title (visually hidden — the list draws its own heading) and the drawer's `aria-label`. */
	title: string;
	onClose: () => void;
	description?: string;
	showSheetTitle?: boolean;
	footer?: Snippet;
	/** The list, told which shape it is in: the drawer's own header carries the close button, the sheet's dialog does. */
	children: Snippet<[{ presentation: "sheet" | "drawer" }]>;
} = $props();

const drawerId = Symbol("comments-drawer");
const drawerFly = reducedMotionAware(fly);

$effect(() => {
	if (presentation !== "drawer") return;
	registerDialog(drawerId);
	return () => deregisterDialog(drawerId);
});

const drawerFocusTrap = focusTrap({
	isTopmost: () => isTopmostDialog(drawerId),
	onEscape: (event) => {
		event.preventDefault();
		event.stopImmediatePropagation();
		onClose();
	},
	// A list that put the reader in a box of its own (a comment just placed) keeps that focus.
	focus: { defer: true, skipIfAlreadyInside: true },
	restoreFocusOnCleanup: true,
});
</script>

{#if presentation === 'sheet'}
	<DialogShell
		{title}
		{description}
		titleVisuallyHidden={!showSheetTitle}
		{footer}
		phonePresentation="sheet"
		zIndexClass="z-menu"
		{onClose}
	>
		{@render children({ presentation: 'sheet' })}
	</DialogShell>
{:else}
	<div
		class="comments-drawer"
		role="dialog"
		aria-modal="true"
		aria-label={title}
		data-testid="comments-drawer"
		{@attach drawerFocusTrap}
		transition:drawerFly={{ duration: 220, x: 280 }}
	>
		{@render children({ presentation: 'drawer' })}
	</div>
{/if}

<style>
	/* Positioned against the body's own row (the text or the board and, when
	   there is room, the comment column): the drawer's top edge is the body's top
	   edge — below the panel's header, tabs and toolbar — and its right edge is
	   the panel's, docked or expanded. Above the text column's own sticky review
	   bar (z-index 5); below the popovers that are portaled to the page
	   (Versions, Download: 130). */
	.comments-drawer {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		z-index: 20;
		display: flex;
		flex-direction: column;
		width: min(280px, 88%);
		background: var(--surface-page);
		border-left: 1px solid var(--border-default);
		box-shadow: var(--shadow-lg);
	}
</style>
