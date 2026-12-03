<script lang="ts">
/** The choices available for selected blocks. Ask Alfy sends the selection to the chat composer. */
import { Ellipsis, MessageSquarePlus, Sparkles } from "@lucide/svelte";
import { t } from "$lib/i18n";
import Menu from "$lib/components/ui/Menu.svelte";
import type { CanvasNode } from "$lib/shared/artifacts/canvas";
import {
	selectionChordAriaKeyShortcuts,
	selectionChordFor,
	selectionChordLabel,
	withChord,
} from "../document/keyboard-shortcuts";
import type { ScreenRect } from "./_lib/floating";
import { measuredBy } from "./_lib/measured-size";
import type { Tool } from "./_lib/tools";
import { boxOf } from "./_lib/review-geometry";
import { selectionPillPlacement } from "./_lib/selection-pill-placement";

let {
	nodes,
	viewport,
	size,
	avoid = null,
	toolbar = null,
	tool,
	readonly,
	hidden,
	askBusy,
	onask,
	oncomment,
}: {
	/** The blocks as they are drawn now, with which ones are selected. */
	nodes: readonly CanvasNode[];
	viewport: { x: number; y: number; zoom: number };
	/** The pane's size: where there is room below the blocks. */
	size: { width: number; height: number };
	/** Where the change pill is on the screen: this pill keeps off it. */
	avoid?: ScreenRect | null;
	/** Where the picked block's own toolbar is on the screen: the pill hangs under it when it is below the block. */
	toolbar?: ScreenRect | null;
	tool: Tool;
	/** The board cannot change now: there is nothing to comment on or ask. */
	readonly: boolean;
	/** The composer the pill opened is open: the pill has done its part. */
	hidden: boolean;
	/** Alfy is arranging: Ask waits. */
	askBusy: boolean;
	onask?: (ids: string[]) => void;
	oncomment: (ids: string[]) => void;
} = $props();

let layerEl = $state<HTMLDivElement | undefined>();
let dismissedKey = $state<string | null>(null);
let overflowTrigger = $state<HTMLButtonElement>();
let overflowOpen = $state(false);
const OVERFLOW_SIZE = { width: 44, height: 44 };

let selected = $derived(
	nodes.filter((node) => node.selected).map((node) => node.id),
);
let dragging = $derived(nodes.some((node) => node.selected && node.dragging));
let key = $derived(selected.join("|"));
let shown = $derived(
	!hidden &&
		!readonly &&
		tool === "select" &&
		selected.length > 0 &&
		!dragging &&
		dismissedKey !== key,
);
// Several picked blocks wear the group box, 9 px out, and its handles, which reach
// a little further: the pill hangs clear of them.
const GROUP_REACH = 9 + 6;
let reach = $derived(selected.length < 2 ? 0 : GROUP_REACH);
let box = $derived.by(() => {
	const around = shown ? boxOf(selected, nodes) : null;
	if (!around || reach === 0) return around;
	const out = reach / (viewport.zoom || 1);
	return {
		x: around.x - out,
		y: around.y - out,
		width: around.width + out * 2,
		height: around.height + out * 2,
	};
});
// What the pane shows of the pill, measured (a phone's is taller and a Hungarian
// label wider): the placement keeps the whole of it inside the pane.
let measuredPill = $state.raw({ width: 0, height: 0 });
// What stands over the pane's bottom corner and is not a block: the zoom control, stacked
// above the board's toolbar on a narrow pane. The pill keeps off it (RC-A #10); a control
// that has stepped aside for the selected block is no obstacle.
function controlsOverBoard(): ScreenRect[] {
	const board = layerEl?.closest<HTMLElement>("[data-testid='canvas-board']");
	if (!board) return [];
	const pane = board.getBoundingClientRect();
	return Array.from(board.querySelectorAll(".canvas-corner, .canvas-toolbar"))
		.filter((control) => getComputedStyle(control).visibility === "visible")
		.map((control) => {
			const rect = control.getBoundingClientRect();
			return {
				left: rect.left - pane.left,
				top: rect.top - pane.top,
				right: rect.right - pane.left,
				bottom: rect.bottom - pane.top,
			};
		});
}

// A text field of the picked block has the focus: the reader is typing in it. In a pane the
// keyboard has left short the docked action keeps off the block (and off its centre always).
// Only the focus is read from the page: the block's place comes from the model and the
// camera, which the page has not caught up with when this runs after a pan.
function typingInPicked(): boolean {
	const board = layerEl?.closest<HTMLElement>("[data-testid='canvas-board']");
	const field = document.activeElement;
	return (
		!!board &&
		field instanceof HTMLElement &&
		board.contains(field) &&
		field.matches(
			"textarea, input[type='text'], input:not([type]), [contenteditable]:not([contenteditable='false'])",
		) &&
		!!field.closest(".svelte-flow__node.selected")
	);
}

let placement = $derived(
	box
		? selectionPillPlacement(box, viewport, size, {
				avoid,
				toolbar,
				controls: controlsOverBoard(),
				keepClear: typingInPicked()
					? {
							left: box.x * viewport.zoom + viewport.x,
							top: box.y * viewport.zoom + viewport.y,
							right: (box.x + box.width) * viewport.zoom + viewport.x,
							bottom: (box.y + box.height) * viewport.zoom + viewport.y,
						}
					: null,
				overflowSize: size.width <= 480 ? OVERFLOW_SIZE : undefined,
				size:
					measuredPill.width > 0 && measuredPill.height > 0
						? measuredPill
						: undefined,
			})
		: null,
);
let inv = $derived(viewport.zoom > 0 ? 1 / viewport.zoom : 1);

// Nothing selected any more: the next selection, even the same block, is a new one.
$effect(() => {
	if (key === "") dismissedKey = null;
	if (!placement?.overflow) overflowOpen = false;
});

let askLabel = $derived(
	withChord($t("artifacts.canvas.ask"), selectionChordLabel("ask")),
);
let commentLabel = $derived(
	withChord(
		$t("artifacts.canvas.selection.note"),
		selectionChordLabel("comment"),
	),
);

/** Only while the reader is working on this board: a key pressed somewhere else in the panel is not for it. */
function insideBoard(): boolean {
	const board = layerEl?.closest("[data-testid='canvas-board']");
	return !board || board.contains(document.activeElement);
}

// Capture phase, so Escape is the pill's before the panel's own handler (which is
// registered earlier, and closes an expanded panel) can see it.
function handleKeydown(event: KeyboardEvent): void {
	if (event.defaultPrevented || readonly || tool !== "select") return;
	const target = event.target instanceof HTMLElement ? event.target : null;
	if (target?.closest("input, textarea, select, [contenteditable='true']"))
		return;
	if (event.key === "Escape") {
		if (!shown || overflowOpen || !insideBoard()) return;
		event.preventDefault();
		event.stopPropagation();
		dismissedKey = key;
		return;
	}
	const chord = selectionChordFor(event);
	if (!chord || selected.length === 0 || hidden || !insideBoard()) return;
	if (chord === "ask" && (askBusy || !onask)) return;
	event.preventDefault();
	if (chord === "ask") onask?.(selected);
	else oncomment(selected);
}
</script>

<svelte:window onkeydowncapture={handleKeydown} />

<!-- z-index 3, inline: above Alfy's rings and the comment pins (2), which the flow's own layers sit under. -->
<div class="selection-layer" style="z-index: 3" style:--inv={inv} bind:this={layerEl}>
	{#if placement}
		<div
			class="anchor nopan"
			data-testid="canvas-selection-pill"
			data-side={placement.side}
			style:left="{placement.x}px"
			style:top="{placement.y}px"
			style:--lift="{placement.lift ?? 0}px"
		>
			{#if placement.overflow}
				<button
					type="button"
					class="btn-icon btn-icon--touch selection-overflow"
					aria-label={$t('artifacts.canvas.selection.label')}
					aria-haspopup="menu"
					aria-expanded={overflowOpen}
					bind:this={overflowTrigger}
					data-testid="canvas-selection-overflow"
					onclick={() => (overflowOpen = !overflowOpen)}
				>
					<Ellipsis size={18} aria-hidden="true" />
				</button>
			{:else}
			<div
				class="pill"
				role="toolbar"
				aria-label={$t('artifacts.canvas.selection.label')}
				{@attach measuredBy((pillSize) => (measuredPill = pillSize))}
			>
				{#if onask}
				<button
					type="button"
					class="action"
					disabled={askBusy}
					aria-keyshortcuts={selectionChordAriaKeyShortcuts('ask')}
					title={askBusy ? $t('artifacts.canvas.ask.busy') : askLabel}
					data-testid="canvas-selection-ask"
					onclick={() => {
						if (!askBusy) onask?.(selected);
					}}
				>
					<Sparkles size={14} strokeWidth={2} aria-hidden="true" />
					{$t('artifacts.canvas.ask')}
				</button>
				{/if}
				<button
					type="button"
					class="action"
					aria-keyshortcuts={selectionChordAriaKeyShortcuts('comment')}
					title={commentLabel}
					data-testid="canvas-selection-comment"
					onclick={() => oncomment(selected)}
				>
					<MessageSquarePlus size={14} strokeWidth={2} aria-hidden="true" />
					{$t('artifacts.canvas.selection.note')}
				</button>
			</div>
			{/if}
		</div>
	{/if}
</div>

{#if placement?.overflow}
	<Menu
		open={overflowOpen}
		trigger={overflowTrigger}
		label={$t('artifacts.canvas.selection.label')}
		testId="canvas-selection-menu"
		onClose={() => (overflowOpen = false)}
	>
		{#if onask}
			<button type="button" class="menu-item" role="menuitem" disabled={askBusy}
				aria-keyshortcuts={selectionChordAriaKeyShortcuts('ask')}
				data-testid="canvas-selection-ask"
				onclick={() => { overflowOpen = false; onask?.(selected); }}>
				<Sparkles size={16} aria-hidden="true" />
				{$t('artifacts.canvas.ask')}
			</button>
		{/if}
		<button type="button" class="menu-item" role="menuitem"
			aria-keyshortcuts={selectionChordAriaKeyShortcuts('comment')}
			data-testid="canvas-selection-comment"
			onclick={() => { overflowOpen = false; oncomment(selected); }}>
			<MessageSquarePlus size={16} aria-hidden="true" />
			{$t('artifacts.canvas.selection.note')}
		</button>
	</Menu>
{/if}

<style>
	.selection-layer {
		position: absolute;
		left: 0;
		top: 0;
		width: 0;
		height: 0;
		pointer-events: none;
	}

	/* Hung from the block's edge and the size of a button whatever the zoom: scaled
	   by 1 / zoom from that point, centred, and stood off the block. Above, it also
	   clears the block's own toolbar; below a block whose toolbar hangs there too
	   (no room above it), it stands under the toolbar by `--lift`. */
	.anchor {
		position: absolute;
		pointer-events: auto;
		transform-origin: 0 0;
		transform: scale(var(--inv)) translate(-50%, calc(14px + var(--lift, 0px)));
		white-space: nowrap;
	}

	.anchor[data-side='above'] {
		transform: scale(var(--inv)) translate(-50%, calc(-100% - 60px - var(--lift, 0px)));
	}

	.selection-overflow {
		background: var(--surface-overlay);
		box-shadow: var(--shadow-md);
	}

	.pill {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		height: 2.375rem; /* 38px, redesign §4.2 item 1 */
		padding: 0.375rem;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background-color: var(--surface-overlay);
		box-shadow: var(--shadow-lg, var(--shadow-md, 0 8px 24px rgba(0, 0, 0, 0.18)));
		animation: selection-pill-in var(--duration-standard, 150ms)
			var(--ease-emphasis, ease) both;
	}

	@keyframes selection-pill-in {
		from {
			opacity: 0;
			transform: translateY(4px) scale(0.98);
		}
		to {
			opacity: 1;
			transform: none;
		}
	}

	.action {
		display: flex;
		align-items: center;
		gap: 0.375rem;
		padding: 0.375rem 0.625rem;
		border: none;
		border-radius: var(--radius-sm);
		background: none;
		color: var(--text-primary);
		font: inherit;
		font-size: 0.8125rem;
		cursor: pointer;
		white-space: nowrap;
	}

	.action:hover:not(:disabled) {
		background-color: var(--surface-elevated);
	}

	.action:focus-visible {
		outline: 2px solid var(--border-focus);
		outline-offset: 1px;
	}

	.action:disabled {
		color: var(--text-muted);
		cursor: not-allowed;
	}

	/* A thumb: the pill grows to 44 px targets (redesign §4.3, Phone). */
	@media (max-width: 480px) {
		.pill {
			height: 3.25rem;
		}

		.action {
			min-height: 2.75rem;
		}
	}
</style>
