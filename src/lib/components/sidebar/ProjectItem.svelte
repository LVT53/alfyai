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
import { formatCountBadge } from "$lib/utils/format";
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
	class="sb-row sb-project-row"
	class:sb-row-drop-active={dropActive}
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
				class="input input-sm"
			/>
		{:else}
			<span class="sb-project-name" title={project.name}>{project.name}</span>
		{/if}
	</div>

	<div class="sb-row-actions">
		<button
			class="btn-icon-bare sb-row-action"
			class:sb-row-action-visible={menuOpen}
			onclick={openProject}
			aria-label={$t('projects.openA11y', { name: project.name })}
			title={$t('projects.openA11y', { name: project.name })}
		>
			<MessageSquarePlus size={16} strokeWidth={2.1} aria-hidden="true" />
		</button>

		{#if !isEditing && chatCount > 0}
			<span
				data-testid={`project-chat-count-${project.id}`}
				aria-label={$t('sidebar.chatCount', { count: chatCount })}
				title={$t('sidebar.chatCount', { count: chatCount })}
				class="count-badge count-badge--inline sb-project-count"
			>{formatCountBadge(chatCount)}</span>
		{/if}

			<!-- Context menu trigger -->
			<button
				bind:this={triggerRef}
				class="btn-icon-bare sb-row-action"
				class:sb-row-action-visible={menuOpen}
				onclick={toggleMenu}
				onkeydown={handleTriggerKeydown}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				aria-label={$t('sidebar.projectOptions')}
			>
			<EllipsisVertical size={16} strokeWidth={2} aria-hidden="true" />
			</button>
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
