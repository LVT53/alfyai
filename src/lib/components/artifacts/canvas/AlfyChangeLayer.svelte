<script lang="ts">
import { untrack } from "svelte";
import { t } from "$lib/i18n";
import type { CanvasNode, Pt } from "$lib/shared/artifacts/canvas";
import ChangePopover from "../document/ChangePopover.svelte";
import { fitCamera, unionOf } from "./_lib/history-view";
import type { ReviewTarget } from "./_lib/review-targets";
import {
	type Box,
	boxOf,
	outOfView,
	padded,
	rectsOf,
} from "./_lib/review-geometry";

const FRAME_PADDING = 14;

let {
	nodes,
	viewport,
	arrangingIds = null,
	targets = [],
	refusedIds = [],
	pulseIds,
	activeId = null,
	goto = null,
	paneSize = { width: 0, height: 0 },
	landed = 0,
	opened = null,
	oncenter,
	oncamera,
	onopen,
	onclose,
	canUndo,
	onundo,
}: {
	nodes: readonly CanvasNode[];
	viewport: { x: number; y: number; zoom: number };
	arrangingIds?: readonly string[] | null;
	targets?: readonly ReviewTarget[];
	refusedIds?: readonly string[];
	pulseIds: readonly string[];
	activeId?: string | null;
	goto?: { id: string; token: number } | null;
	paneSize?: { width: number; height: number };
	landed?: number;
	opened?: { id: string; anchor: HTMLElement } | null;
	oncamera: (camera: { x: number; y: number; zoom: number }) => void;
	oncenter: (point: Pt) => void;
	onopen: (id: string, anchor: HTMLElement) => void;
	onclose: () => void;
	canUndo: (target: ReviewTarget) => boolean;
	onundo: (id: string) => void;
} = $props();

let inv = $derived(viewport.zoom > 0 ? 1 / viewport.zoom : 1);
let frame = $derived.by<Box | null>(() => {
	const box = arrangingIds ? boxOf(arrangingIds, nodes) : null;
	return box ? padded(box, FRAME_PADDING) : null;
});
let targetsById = $derived(
	new Map(targets.map((target) => [target.id, target])),
);
let refusedSet = $derived(new Set(refusedIds));
let pulseSet = $derived(new Set(pulseIds));
let rings = $derived.by(() => {
	const wanted = new Set([...pulseIds, ...refusedIds, ...targetsById.keys()]);
	return rectsOf([...wanted], nodes).map(({ id, box }) => ({
		id,
		box:
			nodes.find((node) => node.id === id)?.type === "frame"
				? padded(box, FRAME_PADDING)
				: box,
	}));
});
let ghosts = $derived(
	targets.filter(
		(target) => target.ghost && !nodes.some((node) => node.id === target.id),
	),
);
let openTarget = $derived(opened ? targetsById.get(opened.id) : undefined);

function pointAt(id: string): Box | undefined {
	return rectsOf([id], nodes)[0]?.box ?? targetsById.get(id)?.ghost;
}

function center(box: Box): void {
	oncenter({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
}

let layer = $state<HTMLDivElement>();

// Measure after the changes bar has taken its space beneath the pane. Its
// entrance shortens the board and lifts both floating controls as it plays.
async function revealLanding(boxes: Box[], board: HTMLElement, token: number) {
	const camera = viewport;
	await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
	const bar = board.parentElement?.querySelector(".review-bar-slot");
	await Promise.allSettled(
		bar?.getAnimations().map((animation) => animation.finished) ?? [],
	);
	if (
		!board.isConnected ||
		landed !== token ||
		viewport.x !== camera.x ||
		viewport.y !== camera.y ||
		viewport.zoom !== camera.zoom
	)
		return;
	const bounds = unionOf(boxes);
	const zoom = board.querySelector(".canvas-corner")?.getBoundingClientRect();
	const toolbar = board
		.querySelector(".canvas-toolbar")
		?.getBoundingClientRect();
	if (!bounds || !zoom || !toolbar) return;
	const pane = board.getBoundingClientRect();
	const room = {
		width: pane.width,
		height: Math.min(zoom.top, toolbar.top) - pane.top,
	};
	const left = camera.x + bounds.x * camera.zoom;
	const top = camera.y + bounds.y * camera.zoom;
	const margin = 8;
	if (
		left >= margin &&
		top >= margin &&
		left + bounds.width * camera.zoom <= room.width - margin &&
		top + bounds.height * camera.zoom <= room.height - margin
	)
		return;
	oncamera(
		fitCamera(
			bounds,
			room,
			{ top: margin, right: margin, bottom: margin, left: margin },
			camera.zoom,
		),
	);
}

let seenLanding = untrack(() => landed);
$effect(() => {
	const token = landed;
	if (!token || token === seenLanding) return;
	seenLanding = token;
	untrack(() => {
		const boxes = targets.flatMap(({ id }) => {
			const box = pointAt(id);
			return box ? [box] : [];
		});
		const board = layer?.closest<HTMLElement>(".canvas-board");
		if (boxes.length && board?.querySelector(".canvas-toolbar--compact")) {
			void revealLanding(boxes, board, token);
			return;
		}
		if (
			boxes.length &&
			paneSize.width > 0 &&
			boxes.every((box) => outOfView(box, viewport, paneSize))
		)
			center(boxes[0]);
	});
});

let appliedGoto = -1;
$effect(() => {
	const request = goto;
	if (!request || request.token === appliedGoto) return;
	appliedGoto = request.token;
	untrack(() => {
		const box = pointAt(request.id);
		if (box) center(box);
	});
});
</script>

<div bind:this={layer} class="alfy-layer" style:--inv={inv} data-testid="alfy-change-layer">
	{#if frame}
		<div class="board-work" data-testid="canvas-arranging-frame" aria-hidden="true"
			style:left="{frame.x}px" style:top="{frame.y}px" style:width="{frame.width}px" style:height="{frame.height}px"></div>
	{/if}
	{#each rings as { id, box } (id)}
		<div class="board-ring" class:board-ring--left={refusedSet.has(id)} class:is-current={id === activeId || pulseSet.has(id)} class:is-pulsing={pulseSet.has(id)}
			data-testid="canvas-alfy-ring" data-node-id={id} aria-hidden="true"
			style:left="{box.x}px" style:top="{box.y}px" style:width="{box.width}px" style:height="{box.height}px"></div>
		{#if targetsById.has(id)}
			<button class="block-change-focus nodrag nopan" type="button" aria-haspopup="dialog"
				aria-label={$t('artifacts.canvas.changes.showBlock')}
				style:left="{box.x}px" style:top="{box.y}px"
				onclick={(event) => onopen(id, event.currentTarget)}></button>
		{/if}
	{/each}
	{#each ghosts as target (target.id)}
		{@const box = target.ghost!}
		<button class="board-ghost nodrag nopan" class:is-current={target.id === activeId} type="button" aria-haspopup="dialog"
			data-testid="canvas-alfy-ghost" data-node-id={target.id}
			style:left="{box.x}px" style:top="{box.y}px" style:width="{box.width}px" style:height="{box.height}px"
			onclick={(event) => onopen(target.id, event.currentTarget)}>
			<span class="board-ghost-text">{target.label ?? $t('artifacts.canvas.changes.removed')}</span>
		</button>
	{/each}
</div>

{#if opened && openTarget}
	<ChangePopover anchor={opened.anchor} summary={openTarget.summary}
		details={openTarget.facts.map((key) => $t(key))}
		previousText={openTarget.previous}
		beforeLabel={$t('artifacts.canvas.changes.wordsBefore')}
		unavailable={canUndo(openTarget) ? undefined : $t('artifacts.canvas.changes.changedSince')}
		onUndo={() => onundo(openTarget!.id)} onClose={onclose} />
{/if}

<style>
	.alfy-layer {
		position: absolute;
		inset: 0 auto auto 0;
		z-index: 2;
		width: 0;
		height: 0;
		pointer-events: none;
	}

	.block-change-focus {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}

	.block-change-focus:focus-visible {
		opacity: 1;
		inline-size: calc(44px * var(--inv));
		block-size: calc(44px * var(--inv));
		outline: 2px solid var(--focus-ring);
	}
</style>
