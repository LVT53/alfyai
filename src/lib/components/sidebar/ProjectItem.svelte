<script lang="ts">
import {
	ChevronRight,
	EllipsisVertical,
	Folder,
	FolderOpen,
	MessageSquarePlus,
	Pencil,
	Trash2,
} from "@lucide/svelte";
import type { Project } from "$lib/server/services/projects";
import { t } from "$lib/i18n";
import Menu from "../ui/Menu.svelte";
import ConfirmDialog from "../ui/ConfirmDialog.svelte";

let {
	project,
	expanded = true,
	menuOpen = false,
	dropActive = false,
	chatCount = 0,
	onToggle,
	onOpenProject,
	onRename,
	onDelete,
	onMenuToggle,
	onMenuClose,
}: {
	project: Project;
	expanded?: boolean;
	menuOpen?: boolean;
	dropActive?: boolean;
	chatCount?: number;
	onToggle?: (payload: { id: string; expanded: boolean }) => void;
	/**
	 * Both doors into the project — its own page, where the composer is already
	 * inside the folder. `focusComposer` is the "New chat" menu item's extra:
	 * that item says "start typing here", so the box it opens takes the caret.
	 * The row's own name still only expands or collapses the folder.
	 */
	onOpenProject?: (payload: { id: string; focusComposer?: boolean }) => void;
	onRename?: (payload: { id: string; name: string }) => void;
	onDelete?: (payload: { id: string }) => void;
	onMenuToggle?: (payload: { id: string; open: boolean }) => void;
	onMenuClose?: (payload: { id: string }) => void;
} = $props();

let isEditing = $state(false);
let editName = $state("");
let inputRef = $state<HTMLInputElement | undefined>(undefined);
let triggerRef = $state<HTMLButtonElement | undefined>(undefined);
let showDeleteConfirm = $state(false);
let point = $state<{ x: number; y: number } | null>(null);
let focusLast = $state(false);

function toggleMenu(event: Event) {
	event.stopPropagation();
	point = null;
	focusLast = false;
	onMenuToggle?.({ id: project.id, open: !menuOpen });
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
	onMenuToggle?.({ id: project.id, open: true });
}

function openContextMenu(event: MouseEvent) {
	if (isEditing) return;
	event.preventDefault();
	event.stopPropagation();
	focusLast = false;
	point = { x: event.clientX, y: event.clientY };
	onMenuToggle?.({ id: project.id, open: true });
}

function startRename(e: MouseEvent) {
	e.stopPropagation();
	isEditing = true;
	editName = project.name;
	onMenuClose?.({ id: project.id });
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
		const trimmed = editName.trim();
		if (trimmed && trimmed !== project.name) {
			onRename?.({ id: project.id, name: trimmed });
		}
	}
}

function handleKeydown(e: KeyboardEvent) {
	if (e.key === "Enter") {
		e.preventDefault();
		// The row's own Enter opens or closes the folder; this Enter only saves.
		e.stopPropagation();
		saveRename();
	} else if (e.key === "Escape") {
		isEditing = false;
	}
}

function handleDelete(e: MouseEvent) {
	e.stopPropagation();
	triggerRef?.focus({ preventScroll: true });
	onMenuClose?.({ id: project.id });
	showDeleteConfirm = true;
}

function confirmDelete() {
	showDeleteConfirm = false;
	onDelete?.({ id: project.id });
}

function openProject(e: MouseEvent) {
	// The row's click belongs to the folder's expand/collapse, so opening the
	// project has to stop here or the folder would toggle on the way out.
	e.stopPropagation();
	onMenuClose?.({ id: project.id });
	onOpenProject?.({ id: project.id });
}

function startChatInProject(e: MouseEvent) {
	e.stopPropagation();
	onMenuClose?.({ id: project.id });
	onOpenProject?.({ id: project.id, focusComposer: true });
}
</script>

<!-- Project folder row -->
<div
	data-testid="project-drop-target"
	data-project-id={project.id}
	class="group flex min-h-[34px] cursor-pointer select-none items-center rounded-lg border border-transparent pr-0.5 pl-1 transition-colors duration-150 hover:border-border-subtle hover:bg-surface-elevated max-md:min-h-[46px]"
	class:project-row-drop-active={dropActive}
	onclick={() => onToggle?.({ id: project.id, expanded: !expanded })}
	oncontextmenu={openContextMenu}
	onkeydown={(event) => event.key === 'Enter' && onToggle?.({ id: project.id, expanded: !expanded })}
	role="button"
	tabindex="0"
>
	<!-- Expand chevron -->
	<span
		class="mr-1 flex h-4 w-4 shrink-0 items-center justify-center text-icon-muted transition-transform duration-150"
		class:rotate-90={expanded}
	>
	<ChevronRight size={12} strokeWidth={2.5} aria-hidden="true" />
	</span>

	<!-- Folder icon -->
	<span class="mr-1.5 flex shrink-0 items-center" class:text-accent={expanded} class:text-icon-muted={!expanded}>
		{#if expanded}
		<FolderOpen size={15} strokeWidth={2} aria-hidden="true" />
		{:else}
		<Folder size={15} strokeWidth={2} aria-hidden="true" />
		{/if}
	</span>

	<!-- Project name / edit input -->
	<div class="min-w-0 flex-1 overflow-hidden">
		{#if isEditing}
			<input
				bind:this={inputRef}
				bind:value={editName}
				onblur={saveRename}
				onkeydown={handleKeydown}
				onclick={(event) => event.stopPropagation()}
				class="w-full rounded-sm border border-border bg-surface-page px-1.5 py-0.5 text-[13px] font-sans text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-accent"
			/>
		{:else}
			<span class="truncate text-[13px] font-medium font-sans text-text-primary">{project.name}</span>
		{/if}
	</div>

	<div class="project-row-actions flex shrink-0 items-center justify-end gap-px">
		<button
			class="project-row-action-button project-inline-action btn-icon-bare flex shrink-0 cursor-pointer items-center justify-center rounded-md text-icon-muted opacity-100 transition-colors duration-150 hover:bg-surface-page hover:text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent md:opacity-0 md:group-hover:opacity-100"
			class:md:opacity-100={menuOpen}
			onclick={openProject}
			aria-label={$t('projects.openA11y', { name: project.name })}
			title={$t('projects.openA11y', { name: project.name })}
		>
			<MessageSquarePlus size={16} strokeWidth={2.1} aria-hidden="true" />
		</button>

		<!-- Count badge + context menu share one slot: the count shows at rest,
		     the dots reveal on hover/focus/menu-open. Below md there is no hover and
		     the dots are always there, so the slot dissolves and the count takes its
		     own place before the buttons (FB-9): a number over the dots read as one
		     garbled glyph. -->
		<div class="project-menu-slot relative flex shrink-0 items-center justify-center max-md:contents">
			{#if !isEditing && chatCount > 0}
				<span
					data-testid={`project-chat-count-${project.id}`}
					aria-label={$t('sidebar.chatCount', { count: chatCount })}
					title={$t('sidebar.chatCount', { count: chatCount })}
					class="project-chat-count-badge pointer-events-none absolute inset-0 inline-flex items-center justify-center text-[11px] font-medium leading-none text-text-muted tabular-nums transition-opacity duration-100 md:opacity-100 max-md:static max-md:order-first max-md:min-w-5 max-md:shrink-0 max-md:px-0.5"
					class:md:opacity-0={menuOpen}
					class:group-hover:md:opacity-0={true}
				>{chatCount}</span>
			{/if}

			<!-- Context menu trigger -->
			<button
				bind:this={triggerRef}
				class="project-row-action-button btn-icon-bare flex shrink-0 cursor-pointer items-center justify-center rounded-md text-icon-muted opacity-100 transition-colors duration-150 hover:bg-surface-page hover:text-icon-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
				class:md:opacity-100={menuOpen}
				onclick={toggleMenu}
				onkeydown={handleTriggerKeydown}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				aria-label={$t('sidebar.projectOptions')}
			>
			<EllipsisVertical size={16} strokeWidth={2} aria-hidden="true" />
			</button>
		</div>
	</div>

	<Menu open={menuOpen} trigger={triggerRef} {point} last={focusLast} side="right"
			label={$t("sidebar.projectOptions")}
			onClose={() => onMenuClose?.({ id: project.id })}>
			<button
				role="menuitem"
				class="menu-item"
				aria-label={$t('sidebar.createChatInProject', { name: project.name })}
				onclick={startChatInProject}
			>
				<span class="menu-icon">
					<MessageSquarePlus size={15} strokeWidth={2.1} aria-hidden="true" />
				</span>
				<span class="menu-text">{$t('sidebar.newChatInProject')}</span>
			</button>
			<button
				role="menuitem"
				class="menu-item"
				onclick={startRename}
			>
			<span class="menu-icon">
				<Pencil size={15} strokeWidth={2} aria-hidden="true" />
			</span>
				<span class="menu-text">{$t('sidebar.rename')}</span>
			</button>
			<div class="menu-sep" role="separator"></div>
			<button
				role="menuitem"
				class="menu-item menu-item--danger"
				onclick={handleDelete}
			>
			<span class="menu-icon">
				<Trash2 size={15} strokeWidth={2} aria-hidden="true" />
			</span>
				<span class="menu-text">{$t('sidebar.delete')}</span>
			</button>
	</Menu>
</div>

{#if showDeleteConfirm}
	<ConfirmDialog
		title={$t('sidebar.deleteProjectTitle')}
		message={$t('sidebar.deleteProjectMessage')}
		confirmText={$t('common.delete')}
		cancelText={$t('common.cancel')}
		confirmVariant="danger"
		onConfirm={confirmDelete}
		onCancel={() => (showDeleteConfirm = false)}
	/>
{/if}

<style>
	.project-row-actions {
		--project-action-size: max(28px, var(--hit));

		height: var(--project-action-size);
	}

	/* The row and its buttons share the same size, so hit areas do not
	   spill onto neighboring rows. */
	@media (max-width: 767px) {
		.project-row-actions {
			--project-action-size: 44px;
		}
	}

	.project-row-action-button {
		--icon-btn: var(--project-action-size);

		min-height: var(--project-action-size);
		min-width: var(--project-action-size);
	}

	.project-row-drop-active,
	.project-row-drop-active:hover {
		background: transparent;
		border-color: transparent;
	}

	.project-row-drop-active .project-inline-action:hover,
	.project-row-drop-active .project-inline-action:focus-visible {
		background: color-mix(in srgb, var(--accent) 18%, transparent 82%);
	}

	.project-inline-action:disabled {
		cursor: wait;
		opacity: 0.82;
	}

</style>
