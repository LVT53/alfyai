<script lang="ts">
import { invalidate } from "$app/navigation";
import { Check, Ellipsis, Folder, Pencil, Trash2, X } from "@lucide/svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import ProjectDeleteConfirm from "$lib/components/sidebar/ProjectDeleteConfirm.svelte";
import { landingIncognitoArmed } from "$lib/stores/ui";
import { showToast } from "$lib/stores/toast";
import { ApiError } from "$lib/client/api/http";
import {
	fetchProjectFiles,
	saveProjectInstructions,
} from "$lib/client/api/projects";
import { consumeProjectComposerFocus } from "$lib/client/conversation-session";
import { WORKSPACE_CONVERSATION_DELETED_EVENT } from "$lib/client/document-workspace-state";
import HomeSurface from "$lib/components/home/HomeSurface.svelte";
import InstructionsDialog from "$lib/components/instructions/InstructionsDialog.svelte";
import type { ProjectKnowledgeItem } from "$lib/server/services/knowledge";
import { t } from "$lib/i18n";
import {
	deleteProjectWithUndo,
	projectDeletionState,
	projects,
	renameProject,
} from "$lib/stores/projects";
import { onMount, tick, untrack } from "svelte";
import {
	type InstructionScope,
	instructionScopeKey,
} from "$lib/shared/instructions";
import ProjectFilesDialog from "./_components/ProjectFilesDialog.svelte";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();

const deletion = $derived($projectDeletionState[data.project.id]);
let menuOpen = $state(false);
let menuTrigger = $state<HTMLButtonElement>();
let lastMenuItem = $state(false);
let deleteConfirmOpen = $state(false);
let editing = $state(false);
let savingName = $state(false);
let editName = $state("");
let nameInput = $state<HTMLInputElement>();

async function startRename() {
	menuOpen = false;
	editName = projectName;
	editing = true;
	await tick();
	nameInput?.select();
	nameInput?.focus();
}

async function stopRename() {
	editing = false;
	await tick();
	menuTrigger?.focus({ preventScroll: true });
}

async function submitRename(event: SubmitEvent) {
	event.preventDefault();
	const name = editName.trim();
	if (!name || savingName) return;
	if (name === projectName) {
		await stopRename();
		return;
	}
	const id = data.project.id;
	savingName = true;
	try {
		await renameProject(id, name);
		if (data.project.id === id) await stopRename();
		showToast({ message: $t("projects.renamed"), type: "success" });
	} catch {
		showToast({ message: $t("sidebar.failedRenameProject"), type: "error" });
	} finally {
		savingName = false;
	}
}

let seededProjectId = $state(untrack(() => data.project.id));
let instructionsText = $state(untrack(() => data.project.instructions ?? ""));
let hasInstructions = $state(untrack(() => data.project.hasInstructions));
let instructionsDialogOpen = $state(false);

// Keep an unread list distinct from an empty project.
let projectFiles = $state<ProjectKnowledgeItem[] | null>(null);
// True only while `projectFiles` is still `null` because the most recent read
// of it failed, not because one is in flight — see `refreshProjectFiles`. The
// modal cannot tell those two apart from `files` alone, since both leave it
// `null`.
let projectFilesFailed = $state(false);
let filesDialogOpen = $state(false);
// Not state: nothing renders it. It orders the reads by the moment they were
// STARTED, which is the only order the list can trust (see below).
let fileReadSequence = 0;

// Taken once per project the page actually shows: the sidebar's "New chat"
// item is the only thing that sets the marker (see conversation-session.ts),
// and it is spent by the open rather than read, so a reload does not steal the
// caret. The same re-seed pass picks it up for the project a navigation
// switched to, which is the only way a reused component can hear a request
// made for the page it is not yet showing.
let focusComposer = $state(
	untrack(() => consumeProjectComposerFocus(data.project.id)),
);

$effect(() => {
	if (seededProjectId === data.project.id) return;
	seededProjectId = data.project.id;
	menuOpen = false;
	editing = false;
	deleteConfirmOpen = false;
	instructionsDialogOpen = false;
	filesDialogOpen = false;
	instructionsText = data.project.instructions ?? "";
	hasInstructions = data.project.hasInstructions;
	focusComposer = consumeProjectComposerFocus(data.project.id);
	// The Files modal's `null` means "not read yet" (see `projectFiles`'s own
	// comment); a leftover list from the project just left is worse than that
	// meaning, because it renders as this project's real answer — rows with
	// Remove buttons that would unlink someone else's document. Clearing it
	// here puts the modal back in its loading state until the effect below's
	// read of the project now on screen lands.
	projectFiles = null;
	projectFilesFailed = false;
});

// A folder renamed in the sidebar is renamed in the sidebar's store the moment
// the rename is saved, and this page's load does not run again for it. So the
// name here is the store's whenever it lists the project — the chat page's
// title bar reads its project segment the same way — and the load's otherwise.
const projectName = $derived(
	$projects.find((project) => project.id === data.project.id)?.name ??
		data.project.name,
);

const projectScope = $derived<InstructionScope>({
	kind: "project",
	projectId: data.project.id,
	name: projectName,
});
const projectScopes = $derived<InstructionScope[]>([projectScope]);
const instructionTextKey = $derived(instructionScopeKey(projectScope));

// The project's chats, in the shape the shared list draws. `atlasFinished` is
// false because this page's own read does not carry it: the Atlas badge
// belongs to the home board's summary, and inventing one here would mean a
// second query for a mark the mockup does not draw on this page.
const recentChats = $derived(
	data.chats.map((chat) => ({ ...chat, atlasFinished: false })),
);

async function save(payload: {
	scope: InstructionScope;
	text: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
	const projectId = data.project.id;
	try {
		const project = await saveProjectInstructions(projectId, payload.text);
		if (data.project.id === projectId) {
			instructionsText = payload.text.trim();
			hasInstructions = project.hasInstructions;
			instructionsDialogOpen = false;
		}
		showToast({ message: $t("projects.instructionsSaved"), type: "success" });
		return { ok: true };
	} catch (error) {
		const message =
			error instanceof ApiError && error.status === 404
				? $t("projects.missing")
				: $t("instructions.saveFailed");
		return { ok: false, error: message };
	}
}

/**
 * Re-read the project's files. A failed read leaves the last answer standing
 * rather than emptying the chip: the previous list was true a moment ago, and
 * "no files" is the one lie that loses the user their way into the modal. The
 * one exception is the FIRST read: with no previous answer to stand on, "left
 * as it was" is `null` forever, which the modal would show as "Loading…"
 * forever too — so a failure with nothing on screen yet is the one case that
 * sets `projectFilesFailed`, for a truthful line instead of an endless spinner.
 *
 * The list is ordered by when a read was STARTED, not by when it answered. A
 * read that began before a removal carries the list from before that removal
 * whatever its latency, and the connection that answers last is not the one
 * carrying the newest truth — a slow first read landing after the removal's own
 * refresh would put the file back on screen, and with it a Remove button for a
 * link that is already gone. So an older answer is dropped, failure included;
 * the same guard covers a navigation to another project, whose reads are newer
 * by the same rule.
 */
async function refreshProjectFiles(projectId: string): Promise<void> {
	const sequence = ++fileReadSequence;
	// A fresh attempt — including a manual retry — goes back to "loading",
	// never straight from one stale error to another.
	projectFilesFailed = false;
	try {
		const files = await fetchProjectFiles(projectId);
		if (projectId !== data.project.id || sequence !== fileReadSequence) return;
		projectFiles = files;
	} catch {
		if (projectId !== data.project.id || sequence !== fileReadSequence) return;
		// Left as it was: an answer no newer than the list on screen has nothing
		// to say about it, whether it succeeded or failed. Unless "as it was" is
		// nothing at all, in which case the modal needs to hear that this failed
		// rather than keep waiting for a read that is not coming back.
		if (projectFiles === null) projectFilesFailed = true;
	}
}

function openFilesDialog(): void {
	filesDialogOpen = true;
	void refreshProjectFiles(data.project.id);
}

// Browser-only (an effect never runs during SSR), and re-run if the route's
// project changes under this component — the count belongs to the project in
// the URL, not to the page instance.
$effect(() => {
	const projectId = data.project.id;
	void refreshProjectFiles(projectId);
});

// A chat deleted in the sidebar leaves this page's list, and its count, now
// rather than on the next visit. The store raises the event once the server has
// deleted the chat; the project read is the load's, so the load runs again.
onMount(() => {
	const reloadAfterDelete = () => {
		void invalidate(`app:project-page:${data.project.id}`);
	};
	window.addEventListener(
		WORKSPACE_CONVERSATION_DELETED_EVENT,
		reloadAfterDelete,
	);
	return () =>
		window.removeEventListener(
			WORKSPACE_CONVERSATION_DELETED_EVENT,
			reloadAfterDelete,
		);
});
</script>

<svelte:head>
	<title>{projectName} · Alfy AI</title>
</svelte:head>

{#snippet projectTitle()}
	<div class="project-title-row">
		{#if editing}
			<form class="project-title-form" onsubmit={submitRename}>
				<input
					bind:this={nameInput}
					bind:value={editName}
					aria-label={$t('projects.name')}
					class="input"
					required
					onkeydown={(event) => {
						if (event.key === 'Escape' && !savingName) {
							event.preventDefault();
							void stopRename();
						}
					}}
				/>
				<button type="submit" class="btn-icon-bare" disabled={savingName || !editName.trim()} aria-label={$t('common.save')}>
					<Check size={18} strokeWidth={2} aria-hidden="true" />
				</button>
				<button type="button" class="btn-icon-bare" disabled={savingName} aria-label={$t('common.cancel')} onclick={stopRename}>
					<X size={18} strokeWidth={2} aria-hidden="true" />
				</button>
			</form>
		{:else}
			<h1 class="page-title" data-testid="project-greeting" class:project-incognito={$landingIncognitoArmed}>{projectName}</h1>
			<button
				bind:this={menuTrigger}
				type="button"
				class="btn-icon-bare project-options"
				aria-label={$t('projects.options')}
				aria-haspopup="menu"
				aria-expanded={menuOpen}
				onclick={() => {
					lastMenuItem = false;
					menuOpen = !menuOpen;
				}}
				onkeydown={(event) => {
					if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
						event.preventDefault();
						lastMenuItem = event.key === 'ArrowUp';
						menuOpen = true;
					}
				}}
			>
				<Ellipsis size={18} strokeWidth={2} aria-hidden="true" />
			</button>
			<Menu open={menuOpen} trigger={menuTrigger} label={$t('projects.options')} align="end" last={lastMenuItem} onClose={() => (menuOpen = false)}>
				<button role="menuitem" type="button" class="menu-item" onclick={startRename}>
					<Pencil size={15} strokeWidth={2} aria-hidden="true" />
					{$t('sidebar.rename')}
				</button>
				<button role="menuitem" type="button" class="menu-item menu-item--danger" onclick={() => {
					menuTrigger?.focus({ preventScroll: true });
					menuOpen = false;
					deleteConfirmOpen = true;
				}}>
					<Trash2 size={15} strokeWidth={2} aria-hidden="true" />
					{$t('projects.deleteAction')}
				</button>
			</Menu>
		{/if}
	</div>
{/snippet}

{#snippet projectControls()}
	<div class="project-controls" data-testid="project-controls">
		<button type="button" class="btn-secondary" data-testid="project-instructions-button" onclick={() => (instructionsDialogOpen = true)}>
			{$t('projects.instructionsLabel')}
			<span>· {$t(hasInstructions ? 'projects.instructionsSet' : 'projects.instructionsUnset')}</span>
		</button>
		<button type="button" class="btn-secondary" data-testid="project-files-button" onclick={openFilesDialog}>
			{$t('projects.filesTitle')}
			{#if projectFiles}<span>· {projectFiles.length}</span>{/if}
		</button>
	</div>
{/snippet}

{#if deletion}
	<section class="project-deleted" aria-live="polite">
		<Folder size={20} strokeWidth={1.75} aria-hidden="true" />
		<h1>{$t('projects.deletedDescription', { name: projectName })}</h1>
		{#if deletion.count > 0}
			<p>{$t(deletion.deleteChats ? 'projects.deleteAlsoDone' : deletion.count === 1 ? 'projects.deleteMovesOne' : 'projects.deleteMoves', { count: deletion.count })}</p>
		{/if}
	</section>
{:else}
	<HomeSurface
		mode={{
			kind: "project",
			project: { id: data.project.id, name: projectName },
			chatCount: data.chatCount,
			lastActivityAt: data.lastActivityAt,
		}}
		recent={recentChats}
		{projectTitle}
		{projectControls}
		{focusComposer}
		displayName={data.user?.displayName ?? null}
		userId={data.user?.id ?? null}
		isAdmin={data.user?.role === "admin"}
		maxMessageLength={data.maxMessageLength}
		composerCommandRegistryEnabled={data.composerCommandRegistryEnabled}
		atlasAvailability={data.atlasAvailability ?? null}
		initialPersonalityId={data.userPersonality ?? null}
	/>

	{#key data.project.id}
		<InstructionsDialog
			open={instructionsDialogOpen}
			scope={projectScope}
			scopes={projectScopes}
			initialText={{ [instructionTextKey]: instructionsText }}
			toastSaveErrors
			onSave={save}
			onClose={() => (instructionsDialogOpen = false)}
		/>

		<ProjectFilesDialog
			open={filesDialogOpen}
			projectId={data.project.id}
			projectName={projectName}
			files={projectFiles}
			filesFailed={projectFilesFailed}
			onRefresh={() => refreshProjectFiles(data.project.id)}
			onClose={() => (filesDialogOpen = false)}
			currentUser={data.user}
		/>
	{/key}

	{#if deleteConfirmOpen}
		<ProjectDeleteConfirm
			count={data.chatCount}
			onCancel={() => (deleteConfirmOpen = false)}
			onConfirm={(deleteChats) => {
				deleteConfirmOpen = false;
				deleteProjectWithUndo(data.project.id, deleteChats);
			}}
		/>
	{/if}
{/if}

<style>
	.project-title-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; }
	.project-title-row h1 {
		display: -webkit-box;
		min-width: 0;
		overflow: hidden;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.project-incognito { font-style: italic; }
	.project-title-form { display: flex; width: 100%; gap: 8px; align-items: center; }
	.project-title-form input { flex: 1; min-width: 0; }
	.project-options, .project-title-form button { min-width: 44px; min-height: 44px; }
	.project-controls { display: flex; gap: 8px; margin-top: 16px; }
	.project-controls button { min-height: 38px; padding-inline: var(--space-md); }
	.project-controls span { color: var(--text-muted); }
	.project-deleted { display: grid; justify-items: center; align-content: start; gap: 8px; padding: 64px 16px; text-align: center; }
	.project-deleted h1 { font-size: 1.125rem; font-weight: 650; }
	.project-deleted p { color: var(--text-muted); }

	@media (max-width: 767px) {
		.project-controls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
		.project-controls button { min-height: 44px; padding-inline: var(--space-sm); flex-wrap: wrap; column-gap: 4px; }
	}
</style>
