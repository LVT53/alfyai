<script lang="ts">
import { tick } from "svelte";
import { preloadData } from "$app/navigation";
import {
	Check,
	ChevronRight,
	EllipsisVertical,
	Folder,
	GitBranch,
	MessageCircleQuestionMark,
	Pencil,
	Pin,
	PinOff,
	SquareCheck,
	Trash2,
	VenetianMask,
	X,
} from "@lucide/svelte";
import type { ConversationListItem } from "$lib/server/services/conversations";
import type { Project } from "$lib/server/services/projects";
import { t } from "$lib/i18n";
import Menu from "../ui/Menu.svelte";
import { isKeyboardFocused } from "$lib/utils/focus-visible";
import ConfirmDialog from "../ui/ConfirmDialog.svelte";
import ConversationTitleText from "$lib/components/chat/ConversationTitleText.svelte";

type SidebarConversation = ConversationListItem & {
	sidebarPinned?: boolean;
	sidebarSortOrder?: number | null;
};

let {
	conversation,
	active = false,
	menuOpen = false,
	projects = [],
	projectLabel = null,
	dragEnabled = false,
	dragImage = null,
	isDragging = false,
	selecting = false,
	selected = false,
	onSelect,
	onSelectionToggle,
	onRename,
	onDelete,
	onTogglePin,
	onMoveToProject,
	onDragStart,
	onDragEnd,
	onMenuToggle,
	onMenuClose,
}: {
	conversation: SidebarConversation;
	active?: boolean;
	menuOpen?: boolean;
	projects?: Project[];
	projectLabel?: string | null;
	dragEnabled?: boolean;
	/** What a drag from this row shows under the pointer instead of the row (a selection's "3 chats"). */
	dragImage?: HTMLElement | null;
	isDragging?: boolean;
	/** A selection is open in the sidebar: the row shows its box and a click picks it instead of opening it. */
	selecting?: boolean;
	selected?: boolean;
	onSelect?: (payload: { id: string }) => void;
	/** The row was picked: `range` is a Shift-click, which extends from the anchor. */
	onSelectionToggle?: (payload: { id: string; range: boolean }) => void;
	onRename?: (payload: { id: string; title: string }) => void;
	onDelete?: (payload: { id: string }) => void;
	onTogglePin?: (payload: { id: string; pinned: boolean }) => void;
	onMoveToProject?: (payload: { id: string; projectId: string | null }) => void;
	onDragStart?: (payload: { id: string }) => void;
	onDragEnd?: (payload: { id: string }) => void;
	onMenuToggle?: (payload: { id: string; open: boolean }) => void;
	onMenuClose?: (payload: { id: string }) => void;
} = $props();

let isEditing = $state(false);
let editTitle = $state("");
let rowRef = $state<HTMLDivElement | undefined>(undefined);
let inputRef = $state<HTMLInputElement | undefined>(undefined);
let triggerRef = $state<HTMLButtonElement | undefined>(undefined);
let showDeleteConfirm = $state(false);
let showProjectSubmenu = $state(false);
let submenuTrigger = $state<HTMLButtonElement>();
let point = $state<{ x: number; y: number } | null>(null);
let focusLast = $state(false);
let focusOnOpen = $state(false);

$effect(() => {
	if (!menuOpen) showProjectSubmenu = false;
});

function handleSelect() {
	if (!isEditing && !menuOpen) {
		onSelect?.({ id: conversation.id });
	}
}

// A click opens the chat, unless a selection is open or a modifier is held:
// Cmd or Ctrl adds the chat to the selection or takes it out, Shift extends
// from the anchor. (Ctrl-click on macOS is a right-click, so it arrives as a
// `contextmenu` and never as a click.)
function handleRowClick(event: MouseEvent) {
	if (isEditing) return;
	if (selecting) {
		onSelectionToggle?.({ id: conversation.id, range: event.shiftKey });
		return;
	}
	if (menuOpen) return;
	if (event.metaKey || event.ctrlKey || event.shiftKey) {
		onSelectionToggle?.({ id: conversation.id, range: event.shiftKey });
		return;
	}
	onSelect?.({ id: conversation.id });
}

function handleRowKeydown(event: KeyboardEvent) {
	if (selecting) {
		if (event.target !== event.currentTarget) return;
		if (event.key === " ") {
			// The page would scroll on Space.
			event.preventDefault();
			onSelectionToggle?.({ id: conversation.id, range: false });
		} else if (event.key === "Enter") {
			onSelectionToggle?.({ id: conversation.id, range: false });
		}
		return;
	}
	// Only the row itself opens the chat: an Enter on the ⋮ trigger (or any
	// other control inside the row) is that control's, and must not select the
	// conversation as it bubbles through the row.
	if (event.target !== event.currentTarget) return;
	if (event.key === "Enter") handleSelect();
}

// The row is a div that calls goto(), so nothing preloads the chat route the
// way an anchor with data-sveltekit-preload-data would: ask for its data on
// intent instead. Preloading is only an optimisation, so a failed load is
// swallowed and can never keep the row from opening the chat.
async function preloadConversationRoute() {
	if (selecting || isEditing) return;
	try {
		await preloadData(`/chat/${conversation.id}`);
	} catch {
		// The navigation itself reports a load failure.
	}
}

function handleRowPointerDown(event: PointerEvent) {
	// Only the primary button points at the chat: the others open the menu or
	// scroll, and a modified press means a selection or a new tab.
	if (event.button !== 0) return;
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	void preloadConversationRoute();
}

function handleRowFocus(event: FocusEvent) {
	// A mouse press focuses the row too; only the keyboard's focus is intent.
	if (!isKeyboardFocused(event.currentTarget as Element | null)) return;
	void preloadConversationRoute();
}

// A Shift-click would also select the text between the two clicks. Not while the
// title is being renamed: in the field it is how a person extends the selection.
function handleRowMouseDown(event: MouseEvent) {
	if (event.shiftKey && !isEditing) event.preventDefault();
}

async function handleSelectOption(e: MouseEvent) {
	// Asked first, while the item is still there: a person on the keyboard has it
	// shown as keyboard focus (`:focus-visible`); a mouse press leaves it focused
	// too, but not shown that way.
	const byKeyboard = isKeyboardFocused(e.currentTarget as Element | null);
	e.stopPropagation();
	showProjectSubmenu = false;
	onMenuClose?.({ id: conversation.id });
	onSelectionToggle?.({ id: conversation.id, range: false });
	// The menu and its button go with this click, and the focus they held goes to
	// <body>. A person on the keyboard needs it somewhere: on this row, the
	// selection's first, whose box is now its one control. A mouse needs nothing,
	// and moving the focus there would scroll the list to the row.
	if (!byKeyboard) return;
	await tick();
	rowRef?.focus();
}

function startRename(e: MouseEvent) {
	e.stopPropagation();
	isEditing = true;
	editTitle = conversation.title;
	showProjectSubmenu = false;
	onMenuClose?.({ id: conversation.id });
	setTimeout(() => {
		if (inputRef) {
			inputRef.focus();
			inputRef.select();
		}
	}, 0);
}

function saveRename() {
	if (isEditing) {
		isEditing = false;
		const trimmedTitle = editTitle.trim();
		if (trimmedTitle && trimmedTitle !== conversation.title) {
			onRename?.({ id: conversation.id, title: trimmedTitle });
		}
	}
}

function handleKeydown(e: KeyboardEvent) {
	if (e.key === "Enter") {
		e.preventDefault();
		// The row's own Enter opens the chat, and once `saveRename` has run
		// `isEditing` no longer holds it back: this Enter only saves.
		e.stopPropagation();
		saveRename();
	} else if (e.key === "Escape") {
		isEditing = false;
	}
}

function handleDelete(e: MouseEvent) {
	e.stopPropagation();
	showProjectSubmenu = false;
	triggerRef?.focus({ preventScroll: true });
	onMenuClose?.({ id: conversation.id });
	showDeleteConfirm = true;
}

function handleTogglePin(e: MouseEvent) {
	e.stopPropagation();
	showProjectSubmenu = false;
	triggerRef?.focus({ preventScroll: true });
	onMenuClose?.({ id: conversation.id });
	onTogglePin?.({ id: conversation.id, pinned: !conversation.sidebarPinned });
}

function confirmDelete() {
	showDeleteConfirm = false;
	onDelete?.({ id: conversation.id });
}

function cancelDelete() {
	showDeleteConfirm = false;
}

function toggleMenu(event: Event) {
	event.stopPropagation();
	point = null;
	focusLast = false;
	focusOnOpen =
		event instanceof KeyboardEvent ||
		(event instanceof MouseEvent &&
			event.detail === 0 &&
			isKeyboardFocused(triggerRef ?? null));
	onMenuToggle?.({ id: conversation.id, open: !menuOpen });
}

function handleTriggerKeydown(event: KeyboardEvent) {
	if (event.key === "Enter" || event.key === " ") {
		event.preventDefault();
		toggleMenu(event);
		return;
	}
	if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
	event.preventDefault();
	event.stopPropagation();
	point = null;
	focusLast = event.key === "ArrowUp";
	focusOnOpen = true;
	onMenuToggle?.({ id: conversation.id, open: true });
}

function openContextMenu(event: MouseEvent) {
	if (isEditing || selecting) return;
	event.preventDefault();
	event.stopPropagation();
	showProjectSubmenu = false;
	focusLast = false;
	focusOnOpen = false;
	point = { x: event.clientX, y: event.clientY };
	onMenuToggle?.({ id: conversation.id, open: true });
}

function openSubmenuFromKeyboard(event: KeyboardEvent) {
	if (event.key !== "ArrowRight") return;
	event.preventDefault();
	showProjectSubmenu = true;
}

function handleMoveToProject(e: MouseEvent, projectId: string | null) {
	e.stopPropagation();
	showProjectSubmenu = false;
	triggerRef?.focus({ preventScroll: true });
	onMenuClose?.({ id: conversation.id });
	onMoveToProject?.({ id: conversation.id, projectId });
}

// A row drags while a selection is open too: the list decides what the drag
// carries (the selection when this row is in it, this row when it is not).
function handleDragStart(event: DragEvent) {
	if (!dragEnabled || isEditing) {
		event.preventDefault();
		return;
	}

	event.stopPropagation();
	showProjectSubmenu = false;
	onMenuClose?.({ id: conversation.id });
	event.dataTransfer?.setData(
		"application/x-alfyai-conversation",
		conversation.id,
	);
	event.dataTransfer?.setData("text/plain", conversation.id);
	if (event.dataTransfer) {
		event.dataTransfer.effectAllowed = "move";
		if (dragImage) event.dataTransfer.setDragImage?.(dragImage, 12, 12);
	}
	onDragStart?.({ id: conversation.id });
}

function handleDragEnd(event: DragEvent) {
	if (dragEnabled) {
		event.stopPropagation();
	}
	onDragEnd?.({ id: conversation.id });
}

function forkIndicatorLabel() {
	const summary = conversation.forkSummary;
	if (!summary) return "";
	return $t("sidebar.forkIndicatorTooltip", {
		title: summary.sourceTitle,
		sequence: summary.forkSequence,
	});
}

let atlasBadgeLabel = $derived(
	conversation.atlasBadge?.label || $t("atlas.sidebarCompletedBadge"),
);
let showAtlasCompletedBadge = $derived(
	!active && conversation.atlasBadge?.status === "succeeded",
);
</script>

<div
  bind:this={rowRef}
  data-testid="conversation-item"
	data-conversation-id={conversation.id}
  class="group relative flex min-h-[32px] cursor-pointer items-center justify-between rounded-lg border border-transparent transition-colors duration-150 hover:border-border-subtle hover:bg-surface-elevated focus-visible:bg-surface-elevated focus-visible:outline-none"
	style="padding: 0 0 0 6px; pointer-events: auto;"
  class:bg-surface-elevated={active}
  class:border-accent={active}
  class:shadow-sm={active}
	class:conversation-item-dragging={isDragging}
	class:conversation-item-selecting={selecting}
	class:conversation-item-selected={selecting && selected}
	data-selected={selecting ? String(selected) : undefined}
	aria-pressed={selecting ? selected : undefined}
	draggable={dragEnabled && !isEditing}
  onclick={handleRowClick}
	onmousedown={handleRowMouseDown}
	onpointerdown={handleRowPointerDown}
	onfocus={handleRowFocus}
	oncontextmenu={openContextMenu}
	ondragstart={handleDragStart}
	ondragend={handleDragEnd}
  onkeydown={handleRowKeydown}
  role="button"
  tabindex="0"
>
	<div class="flex min-w-0 flex-1 overflow-hidden pr-1">
		{#if isEditing}
			<input
				data-testid="title-input"
				bind:this={inputRef}
				bind:value={editTitle}
				onblur={saveRename}
				onkeydown={handleKeydown}
				onclick={(event) => event.stopPropagation()}
				class="min-h-[44px] w-full rounded-sm border border-border bg-surface-page px-2 py-1 text-sm font-sans text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-accent"
			/>
		{:else}
			<div class="flex min-w-0 items-center gap-1.5 px-1.5">
				{#if selecting}
					<!-- The box only draws the state: the row says it with aria-pressed. -->
					<span
						data-testid="conversation-select-checkbox"
						aria-hidden="true"
						class={selected
							? "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-accent-fill bg-accent-fill text-on-accent transition-colors duration-150"
							: "flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border border-icon-muted transition-colors duration-150"}
					>
						{#if selected}
							<Check size={12} strokeWidth={3} aria-hidden="true" />
						{/if}
					</span>
				{/if}
				{#if conversation.forkSummary}
					{@const indicatorLabel = forkIndicatorLabel()}
					<span
						class="fork-indicator"
						role="img"
						aria-label={indicatorLabel}
						title={indicatorLabel}
					>
					<GitBranch size={13} strokeWidth={2.2} aria-hidden="true" />
					</span>
				{/if}
				{#if showAtlasCompletedBadge}
					<span
						class="atlas-completed-badge"
						role="img"
						aria-label={atlasBadgeLabel}
						title={atlasBadgeLabel}
					></span>
				{/if}
				<!-- Incognito redesign — a mask before the title, in the same slot
				     as the fork and Atlas marks, so it never sits on the trailing
				     side where the three dots live. -->
				{#if conversation.memoryIncognito}
					<span
						class="fork-indicator incognito-mark"
						data-testid="conversation-incognito-mark"
						role="img"
						aria-label={$t('sidebar.incognitoMark')}
						title={$t('sidebar.incognitoMark')}
					>
						<VenetianMask size={13} strokeWidth={2.2} aria-hidden="true" />
					</span>
				{/if}
				<!-- Ask me first: a question mark in the same slot for a chat that
				     waits for the person's answer. The icon is all it shows: no
				     words on screen and no `title`, so the label is for a screen
				     reader. -->
				{#if conversation.waitingForAnswer}
					<span
						class="fork-indicator waiting-mark"
						data-testid="conversation-waiting-mark"
						role="img"
						aria-label={$t('sidebar.waitingForAnswer')}
					>
						<MessageCircleQuestionMark size={13} strokeWidth={2.2} aria-hidden="true" />
					</span>
				{/if}
			<div class="min-w-0 flex-1">
				<div class="truncate text-[13px] font-sans text-text-primary">
					<ConversationTitleText title={conversation.title} />
				</div>
				{#if projectLabel}
					<div class="truncate text-[10px] leading-3 text-text-muted">{projectLabel}</div>
				{/if}
			</div>
			</div>
		{/if}
	</div>

	<!-- While a selection is open the row has no options button and no menu: the
	     box on the left is its only control. -->
	{#if !selecting}
	<div class="relative flex min-h-[32px] min-w-[28px] flex-shrink-0 items-center justify-center">
		<button
			bind:this={triggerRef}
			class="btn-icon-bare flex min-h-[28px] min-w-[28px] flex-shrink-0 items-center justify-center rounded-md text-icon-muted opacity-100 transition-colors duration-150 hover:bg-surface-page hover:text-icon-primary hover:opacity-100 focus-visible:bg-surface-page focus-visible:opacity-100 focus-visible:outline-none md:opacity-0 md:group-hover:opacity-100 cursor-pointer"
			class:opacity-100={menuOpen || active}
			class:md:opacity-100={menuOpen || active}
			onclick={toggleMenu}
			onkeydown={handleTriggerKeydown}
			aria-label={$t('sidebar.conversationOptions')}
			aria-haspopup="menu"
			aria-expanded={menuOpen}
		>
		<EllipsisVertical size={16} strokeWidth={2} aria-hidden="true" />
		</button>

		<Menu open={menuOpen} trigger={triggerRef} {point} last={focusLast} {focusOnOpen} covered={showProjectSubmenu} align="end"
			label={$t("sidebar.conversationOptions")}
			onClose={() => onMenuClose?.({ id: conversation.id })}>
				<button
					role="menuitem"
					data-testid="pin-option"
					class="menu-item"
					onclick={handleTogglePin}
				>
				<span class="menu-icon">
					{#if conversation.sidebarPinned}
						<PinOff size={16} strokeWidth={2} aria-hidden="true" />
					{:else}
						<Pin size={16} strokeWidth={2} aria-hidden="true" />
					{/if}
				</span>
					<span class="menu-text">{conversation.sidebarPinned ? $t('sidebar.unpinFromSidebar') : $t('sidebar.pinToSidebar')}</span>
				</button>
				<button
					role="menuitem"
					data-testid="rename-option"
					class="menu-item"
					onclick={startRename}
				>
				<span class="menu-icon">
					<Pencil size={15} strokeWidth={2} aria-hidden="true" />
				</span>
					<span class="menu-text">{$t('sidebar.rename')}</span>
				</button>

				{#if projects.length > 0 || conversation.projectId}
					<button
						role="menuitem"
						class="menu-item"
						bind:this={submenuTrigger}
						aria-haspopup="menu"
						aria-expanded={showProjectSubmenu}
						onkeydown={openSubmenuFromKeyboard}
						onclick={() => (showProjectSubmenu = !showProjectSubmenu)}
					>
						<span class="menu-icon">
							<Folder size={15} strokeWidth={2} aria-hidden="true" />
						</span>
					<span class="menu-text">{$t('sidebar.moveToProject')}</span>
					<ChevronRight class="shrink-0 text-icon-muted mr-1" size={13} strokeWidth={2.5} aria-hidden="true" />
					</button>
				{/if}

				<button
					role="menuitem"
					data-testid="select-option"
					class="menu-item"
					onclick={handleSelectOption}
				>
				<span class="menu-icon">
					<SquareCheck size={15} strokeWidth={2} aria-hidden="true" />
				</span>
					<span class="menu-text">{$t('sidebar.select')}</span>
				</button>

				<div class="menu-sep" role="separator"></div>
				<button
					role="menuitem"
					data-testid="delete-option"
					class="menu-item menu-item--danger"
					onclick={handleDelete}
				>
				<span class="menu-icon">
					<Trash2 size={15} strokeWidth={2} aria-hidden="true" />
				</span>
					<span class="menu-text">{$t('sidebar.delete')}</span>
				</button>
			</Menu>

		<!-- Project submenu flyout -->
		<Menu open={menuOpen && showProjectSubmenu} trigger={submenuTrigger} side="right" parentMenu
			label={$t("sidebar.moveToProject")}
			onClose={() => (showProjectSubmenu = false)}
			onCloseBranch={() => onMenuClose?.({ id: conversation.id })}>
				{#each projects as proj (proj.id)}
					<button
						class="menu-item"
						role="menuitemradio"
						aria-checked={conversation.projectId === proj.id}
						onclick={(event) => handleMoveToProject(event, proj.id)}
					>
						<span class="menu-icon">
							<Folder size={15} strokeWidth={2} aria-hidden="true" />
						</span>
					<span class="menu-text" title={proj.name}>{proj.name}</span>
					{#if conversation.projectId === proj.id}
						<Check class="ml-auto shrink-0 text-accent" size={14} strokeWidth={2.5} aria-hidden="true" />
						{/if}
					</button>
				{/each}
				{#if conversation.projectId}
					<div class="menu-sep" role="separator"></div>
					<button
						class="menu-item"
						role="menuitem"
						onclick={(event) => handleMoveToProject(event, null)}
					>
				<span class="menu-icon">
					<X size={15} strokeWidth={2} aria-hidden="true" />
				</span>
						<span class="menu-text">{$t('sidebar.removeFromProject')}</span>
					</button>
				{/if}
			</Menu>
	</div>
	{/if}
</div>

{#if showDeleteConfirm}
	<ConfirmDialog
		title={$t('sidebar.deleteConversationTitle')}
		message={$t('sidebar.deleteConversationMessage')}
		confirmText={$t('common.delete')}
		cancelText={$t('common.cancel')}
		confirmVariant="danger"
		initialFocus="cancel"
		onConfirm={confirmDelete}
		onCancel={cancelDelete}
	/>
{/if}

<style>
	.atlas-completed-badge {
		width: 0.55rem;
		height: 0.55rem;
		flex: 0 0 auto;
		border-radius: 999px;
		background: var(--accent);
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 20%, transparent);
	}

	.conversation-item-dragging {
		opacity: 0.58;
	}

	/* A selection is open: the rows that are picked say so, on top of the row's
	   own hover and open-chat looks. */
	.conversation-item-selected {
		border-color: color-mix(in srgb, var(--accent) 35%, transparent);
		background: var(--accent-tint);
	}

	.conversation-item-selected:hover {
		background: var(--accent-tint-strong);
	}

	/* The tint above takes the row's focus background, so a focused row gets a
	   mark of its own while a selection is open. */
	.conversation-item-selecting:focus-visible {
		box-shadow: 0 0 0 2px var(--focus-ring);
	}

	.fork-indicator {
		position: relative;
		display: inline-flex;
		flex: 0 0 auto;
		align-items: center;
		justify-content: center;
		color: var(--text-muted);
		cursor: help;
		padding: 0;
	}

	/* The marks name themselves through their native `title`. They used to
	   carry a hand-drawn tooltip as well, but it was absolutely positioned
	   above the row inside the title column's `overflow-hidden` wrapper, so
	   it was clipped away on every hover and never once showed. */

	/* The mask shares the fork mark's box; only its glyph differs. */
	.incognito-mark {
		color: var(--text-muted);
	}

	/* The question mark of a chat that waits for the person's answer shares the
	   fork mark's box too, in the accent colour. It has no `title`, so it does
	   not ask for the help cursor either: it is part of the row, which opens
	   the chat. */
	.waiting-mark {
		color: var(--accent);
		cursor: inherit;
	}
</style>
