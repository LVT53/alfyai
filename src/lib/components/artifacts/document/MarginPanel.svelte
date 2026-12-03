<script lang="ts">
import { X } from "@lucide/svelte";
import type { ComponentProps } from "svelte";
import { t } from "$lib/i18n";
import type { DocumentTab } from "$lib/server/services/artifacts/serialize/document";
import type { ArtifactComment } from "$lib/server/services/artifacts/types";
import type { AnchorResolution } from "$lib/shared/artifacts/anchor";
import { type DocumentBlock, mapBlocksToTabs } from "$lib/shared/artifact-document/blocks";
import { prefersReducedMotion } from "$lib/utils/motion";
import RefusalNotice from "../RefusalNotice.svelte";
import { groupResolvableByTab, orderCommentsByPosition, otherTabRows, resolveCommentAnchors } from "./comment-threads";
import NoteCard from "./NoteCard.svelte";

type CardRequest = { commentId: string; token: number };
type MarginRefusal = { blockId: string | null } & ComponentProps<typeof RefusalNotice>;

let {
	comments, blocks, resolutions: resolutionsProp, tabs, activeTabId,
	layout = "rail", refusal = null, activeCommentId = null, focusRequest = null,
	revealRequest = null, onEdit, onDelete, onGotoAnchor, onActiveCommentChange,
	onActivateTab, onClose,
}: {
	comments: ArtifactComment[];
	blocks: DocumentBlock[];
	resolutions?: Map<string, AnchorResolution>;
	tabs: DocumentTab[];
	activeTabId: string;
	layout?: "rail" | "grouped";
	refusal?: MarginRefusal | null;
	activeCommentId?: string | null;
	focusRequest?: CardRequest | null;
	revealRequest?: (CardRequest & { force?: boolean }) | null;
	onEdit: (id: string, body: string) => Promise<void>;
	onDelete: (id: string) => void;
	onGotoAnchor?: (blockId: string, from: number, to: number) => void;
	onActiveCommentChange?: (id: string | null) => void;
	onActivateTab?: (tabId: string) => void;
	onClose?: (() => void) | undefined;
} = $props();

const resolutions = $derived(resolutionsProp ?? resolveCommentAnchors(comments, blocks));
const grouped = $derived(groupResolvableByTab(comments, resolutions, blocks, tabs));
const inView = $derived(layout === "grouped" ? grouped : grouped.filter((group) => !group.tab || group.tab.id === activeTabId));
const orphaned = $derived(orderCommentsByPosition(comments.filter((comment) => resolutions.get(comment.id)?.blockId == null), resolutions, blocks));
const otherTabs = $derived(layout === "rail" ? otherTabRows(comments, blocks, tabs, activeTabId) : []);
const notice = $derived.by(() => {
	if (!refusal) return null;
	const { blockId: _blockId, ...props } = refusal;
	return props;
});

const refusalPlacement = $derived.by(() => {
	if (!refusal || layout !== "rail") return null;
	const blockIndex = blocks.findIndex((block) => block.id === refusal.blockId);
	if (blockIndex < 0) return null;
	const notesInRail = inView.flatMap((group) => group.comments);
	const refusalTab = refusal.blockId ? mapBlocksToTabs(blocks, tabs).get(refusal.blockId) : undefined;
	if (refusalTab && refusalTab !== activeTabId) return null;
	return notesInRail.find((comment) =>
		blocks.findIndex((block) => block.id === resolutions.get(comment.id)?.blockId) >= blockIndex,
	)?.id ?? (notesInRail.length > 0 ? "end" : null);
});

let pointerInside = false;
let focusInside = false;

function gotoFor(comment: ArtifactComment): (() => void) | undefined {
	const resolution = resolutions.get(comment.id);
	const blockId = resolution?.blockId;
	if (!onGotoAnchor || !resolution || blockId == null) return undefined;
	return () => onGotoAnchor(blockId, resolution.from, resolution.to);
}

function handleCardClick(event: MouseEvent, comment: ArtifactComment) {
	const target = event.target;
	if (!(target instanceof Element) || target.closest("button, a, textarea, input, form")) return;
	if (!window.getSelection()?.toString()) gotoFor(comment)?.();
}

function focusOnRequest(
	node: HTMLElement,
	params: {
		commentId: string;
		request: { commentId: string; token: number } | null;
	},
) {
	let appliedToken: number | null = null;
	function apply(p: typeof params) {
		if (
			p.request &&
			p.request.commentId === p.commentId &&
			p.request.token !== appliedToken
		) {
			appliedToken = p.request.token;
			node.scrollIntoView?.({
				block: "nearest",
				behavior: prefersReducedMotion() ? "auto" : "smooth",
			});
			node.focus();
		}
	}
	apply(params);
	return { update: apply };
}

/** Scroll-follow's card side: bring the named card into view, leaving focus alone — and leaving the reader alone while they are using the list. */
function revealOnRequest(
	node: HTMLElement,
	params: {
		commentId: string;
		request: { commentId: string; token: number; force?: boolean } | null;
	},
) {
	let appliedToken: number | null = null;
	function apply(p: typeof params) {
		if (
			!p.request ||
			p.request.commentId !== p.commentId ||
			p.request.token === appliedToken
		) {
			return;
		}
		appliedToken = p.request.token;
		if (!p.request.force && (pointerInside || focusInside)) return;
		// A card that was just created is brought in at once, never mid-glide:
		// the new comment's own flight (`DocumentBody.svelte`) measures where
		// it lands.
		node.scrollIntoView?.({
			block: "nearest",
			behavior: p.request.force || prefersReducedMotion() ? "auto" : "smooth",
		});
	}
	apply(params);
	return { update: apply };
}

</script>

{#snippet card(comment: ArtifactComment)}
	<!-- The quote button provides the keyboard route to the same anchor. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (The quote button gives keyboard users the same action.) -->
	<li
		tabindex="-1"
		onclick={(event) => handleCardClick(event, comment)}
		data-comment-id={comment.id}
		use:focusOnRequest={{ commentId: comment.id, request: focusRequest }}
		use:revealOnRequest={{ commentId: comment.id, request: revealRequest }}
		onpointerenter={() => onActiveCommentChange?.(comment.id)}
		onpointerleave={() => onActiveCommentChange?.(null)}
		onfocusin={() => onActiveCommentChange?.(comment.id)}
		onfocusout={(event) => {
			if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
				onActiveCommentChange?.(null);
			}
		}}
	>
		<NoteCard
			{comment}
			active={activeCommentId === comment.id}
			onGoto={gotoFor(comment)}
			onSave={(body) => onEdit(comment.id, body)}
			onDelete={() => onDelete(comment.id)}
		/>
	</li>
{/snippet}

<div class="note-list" data-testid="document-notes-list" role="region" aria-label={$t("artifacts.document.note.title")}
	onpointerenter={() => (pointerInside = true)}
	onpointerleave={() => (pointerInside = false)}
	onfocusin={() => (focusInside = true)}
	onfocusout={(event) => {
		focusInside = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
	}}
>
	{#if layout === 'rail' || onClose}
		<div class="note-list-heading">
			<h3>{$t('artifacts.document.note.title')}</h3>
			{#if onClose}
				<button type="button" class="btn-icon-bare" aria-label={$t('common.close')} onclick={onClose}>
					<X size={16} aria-hidden="true" />
				</button>
			{/if}
		</div>
	{/if}
	{#if notice && refusalPlacement === null}<RefusalNotice {...notice} />{/if}
	{#if inView.length === 0 && orphaned.length === 0 && !notice}
		<p class="text-text-muted">{$t('artifacts.document.note.empty')}</p>
	{/if}
	{#each inView as group (group.tab?.id ?? '')}
		{#if layout === 'grouped' && group.tab}<h4>{group.tab.title}</h4>{/if}
		<ul class="note-list-items">
			{#each group.comments as comment (comment.id)}
				{#if notice && refusalPlacement === comment.id}<li><RefusalNotice {...notice} /></li>{/if}
				{@render card(comment)}
			{/each}
		</ul>
	{/each}
	{#if notice && refusalPlacement === 'end'}<RefusalNotice {...notice} />{/if}
	{#each otherTabs as row (row.tab.id)}
		<button type="button" class="btn-ghost" onclick={() => onActivateTab?.(row.tab.id)}>
			{row.tab.title} · {$t('artifacts.document.note.count', { count: row.open + row.resolved })}
		</button>
	{/each}
	{#if orphaned.length > 0}
		<ul class="note-list-items">
			{#each orphaned as comment (comment.id)}{@render card(comment)}{/each}
		</ul>
	{/if}
</div>
