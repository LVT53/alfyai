<script lang="ts">
import { X } from "@lucide/svelte";
import { tick, untrack } from "svelte";
import { type I18nKey, t } from "$lib/i18n";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import type { Anchor } from "$lib/shared/artifacts/anchor";
import { prefersReducedMotion } from "$lib/utils/motion";
import {
	isPhoneViewport,
	watchPhoneViewport,
} from "$lib/utils/viewport.svelte";
import CommentsSurface from "../CommentsSurface.svelte";
import { commentRailWidth } from "../document/comment-threads";
import NoteCard from "../document/NoteCard.svelte";
import { metaFor } from "./_lib/block-meta";
import { isOrphaned, nodeWords } from "./_lib/comments";
import type { CanvasCommentsController } from "./_lib/comments-controller.svelte";

let {
	controller,
	panelWidth,
}: {
	controller: CanvasCommentsController;
	panelWidth: number;
} = $props();

let isPhone = $state(isPhoneViewport());
let listEl = $state<HTMLDivElement | null>(null);
let appliedFocus = -1;

$effect(() => watchPhoneViewport((phone) => (isPhone = phone)));

let railWidth = $derived(commentRailWidth(panelWidth));
let presentation = $derived<"rail" | "drawer" | "sheet">(
	isPhone ? "sheet" : railWidth === null ? "drawer" : "rail",
);

let rows = $derived(
	controller.visibleNotes.map((thread) => ({
		thread,
		orphaned: isOrphaned(thread, controller.nodes),
	})),
);
let placed = $derived(rows.filter((row) => !row.orphaned));
let orphans = $derived(rows.filter((row) => row.orphaned));
let body = $state("");
let saving = $state(false);
let failed = $state(false);
function resetDraft(node: HTMLTextAreaElement) {
	body = "";
	failed = false;
	// DialogShell portals its content after the textarea is created.
	void tick().then(() => {
		if (node.isConnected) node.focus();
	});
}
async function submit(event: Event, anchor: Anchor) {
	event.preventDefault();
	if (saving || !body.trim()) return;
	saving = true;
	failed = false;
	try {
		await controller.post(anchor, body.trim());
	} catch {
		failed = true;
	} finally {
		saving = false;
	}
}
function targetName(anchor: Anchor | null): string {
	if (anchor?.kind !== "node") return $t("artifacts.canvas.note.spot");
	const node = controller.nodes.find(
		(candidate) => candidate.id === anchor.nodeId,
	);
	if (!node) return $t("artifacts.canvas.note.spot");
	return nodeWords(node) ?? $t(metaFor(node.type).labelKey as I18nKey);
}

function goTo(commentId: string): void {
	controller.goToThread(commentId);
	if (presentation !== "rail") controller.hide();
}

// A pressed pin asks for its card: scroll it into view and focus it, once per request.
$effect(() => {
	const request = controller.focus;
	if (!request || request.token === appliedFocus) return;
	untrack(() => {
		void tick().then(() => {
			const card = [
				...(listEl?.querySelectorAll<HTMLElement>("[data-comment-id]") ?? []),
			].find((candidate) => candidate.dataset.commentId === request.commentId);
			if (!card) return;
			appliedFocus = request.token;
			card.scrollIntoView({
				block: "nearest",
				behavior: prefersReducedMotion() ? "auto" : "smooth",
			});
			card.focus();
		});
	});
});
</script>

{#snippet card(thread: ArtifactComment, orphaned: boolean)}
	<div role="group" data-comment-id={thread.id} tabindex="-1"
		onmouseenter={() => controller.hover(thread.id)}
		onmouseleave={() => controller.hover(null)}>
		<NoteCard
			comment={thread}
			testId="canvas-note"
			location={targetName(thread.anchor)}
			goneText={$t("artifacts.canvas.note.gone")}
			active={controller.activeId === thread.id}
			onGoto={orphaned ? undefined : () => goTo(thread.id)}
			onSave={(text) => controller.edit(thread.id, text)}
			onDelete={() => controller.remove(thread.id)}
		/>
	</div>
{/snippet}

{#snippet list(shape: 'rail' | 'drawer' | 'sheet')}
	<div class="canvas-comments" data-layout={shape}>
		{#if shape !== 'sheet'}
			<header class="canvas-notes-heading">
				<h2>{$t('artifacts.note.title')}</h2>
				{#if shape === 'drawer'}
					<button type="button" class="btn-icon-bare" aria-label={$t('common.close')} onclick={() => controller.hide()}><X size={16} aria-hidden="true" /></button>
				{/if}
			</header>
		{/if}
		<div class="canvas-comments-list" data-testid="canvas-comments-list" bind:this={listEl}>
			{#if controller.draft}
				{@const anchor = controller.draft}
				{#key controller.draftToken}
					<form class="note-card" data-testid="board-note-composer" onsubmit={(event) => submit(event, anchor)}>
						<p class="note-card-quote">{targetName(anchor)}</p>
						<textarea rows="3" class="input" use:resetDraft bind:value={body}
							onkeydown={(event) => {
								if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void submit(event, anchor);
								if (event.key === "Escape" && !saving) {
									event.preventDefault();
									event.stopPropagation();
									controller.cancelDraft();
								}
							}}
							aria-label={$t('artifacts.note.placeholder')}
							placeholder={$t('artifacts.note.placeholder')} disabled={saving}></textarea>
						{#if failed}<p class="inline-error" role="alert">{$t('artifacts.note.saveFailed')}</p>{/if}
						<div class="note-card-actions">
							<button type="button" class="btn-ghost" onclick={() => controller.cancelDraft()} disabled={saving}>{$t('common.cancel')}</button>
							<button type="submit" class="btn-primary" disabled={saving || !body.trim()}>{$t('artifacts.note.save')}</button>
						</div>
					</form>
				{/key}
			{/if}
			{#each placed as row (row.thread.id)}
				{@render card(row.thread, false)}
			{/each}
			{#if rows.length === 0 && !controller.draft}
				<p class="canvas-comments-empty">{$t('artifacts.note.empty')}</p>
			{/if}
			{#if orphans.length > 0}
				<details data-testid="board-notes-removed" bind:open={controller.orphanedOpen}>
					<summary>{$t('artifacts.canvas.note.removedFold', { count: orphans.length })}</summary>
					{#each orphans as row (row.thread.id)}
						{@render card(row.thread, true)}
					{/each}
				</details>
			{/if}
		</div>
		<span class="sr-only" role="status" aria-live="polite">{controller.status}</span>
	</div>
{/snippet}

{#if controller.open}
	{#if presentation === 'rail'}
		<aside
			class="canvas-comments-rail"
			style:width="{railWidth}px"
			aria-label={$t('artifacts.note.title')}
			data-testid="canvas-comments-rail"
		>
			{@render list('rail')}
		</aside>
	{:else}
		<CommentsSurface
			{presentation}
			title={$t('artifacts.note.title')}
			description={$t('artifacts.canvas.note.sheetDescription')}
			showSheetTitle
			onClose={() => controller.hide()}
		>
			{#snippet children({ presentation: shown })}
				{@render list(shown)}
			{/snippet}
			{#snippet footer()}
				<button type="button" class="btn-secondary canvas-notes-close" data-testid="board-notes-close" onclick={() => controller.hide()}>{$t('common.close')}</button>
			{/snippet}
		</CommentsSurface>
	{/if}
{/if}

<style>
	/* Beside the board, the way the Document's column is beside its text: as tall
	   as the board, its own scroll, a hairline between. */
	.canvas-comments-rail {
		display: flex;
		flex: 0 0 auto;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
		border-left: 1px solid var(--border-subtle);
		background-color: var(--surface-page);
	}

	.canvas-comments {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		height: 100%;
		min-height: 0;
	}

	/* One scroll for the whole list — the composer, the cards, the removed-block
	   fold — with room under the last row so nothing ends up hugging the bottom
	   edge. `overscroll-behavior` keeps a fling at the end from carrying on. */
	.canvas-comments-list {
		display: flex;
		flex: 1 1 auto;
		flex-direction: column;
		gap: 0.5rem;
		min-height: 0;
		padding: 0.25rem 0.375rem 1.5rem;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.canvas-comments[data-layout='sheet'] [data-comment-id] {
		scroll-margin-top: 4.5rem;
	}

	.canvas-comments-empty {
		margin: 0;
		padding: 0.25rem 0.125rem;
		color: var(--text-muted);
		font-size: 0.78125rem;
		line-height: 1.5;
	}

	.canvas-notes-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.canvas-notes-close { width: 100%; }

	.canvas-notes-heading h2 {
		margin: 0;
		padding: 0.75rem;
		font-size: var(--text-sm);
	}
</style>
