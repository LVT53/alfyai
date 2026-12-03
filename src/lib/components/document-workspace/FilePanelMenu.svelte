<script lang="ts">
import { Ellipsis, Eye, FolderPlus, Pencil, Trash2 } from "@lucide/svelte";
import { t } from "$lib/i18n";
import {
	readKnowledgeText,
	renameKnowledgeFile,
} from "$lib/client/api/knowledge";
import { fetchProjects, linkProjectFiles } from "$lib/client/api/projects";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import Menu from "$lib/components/ui/Menu.svelte";

let {
	live,
	artifactId,
	title,
	onRename,
	extractedTextId,
	onDelete,
}: {
	live: boolean;
	artifactId?: string | null;
	title: string;
	onRename: (title: string) => void;
	extractedTextId?: string | null;
	onDelete?: () => void;
} = $props();

let trigger = $state<HTMLButtonElement>();
let open = $state(false);
let reading = $state<Promise<string | null> | null>(null);
let projects = $state<ReturnType<typeof fetchProjects> | null>(null);
let linkStatus = $state<"idle" | "saving" | "error" | "done">("idle");

function closeMenu() {
	open = false;
	trigger?.focus({ preventScroll: true });
}

let renameOpen = $state(false);
let nextTitle = $state("");
let renameError = $state(false);
let renaming = $state(false);
const renameInputId = $props.id();

function openRename() {
	closeMenu();
	nextTitle = title;
	renameError = false;
	renameOpen = true;
}

async function renameFile(fileId: string) {
	if (renaming || !nextTitle.trim()) return;
	renaming = true;
	renameError = false;
	try {
		onRename(await renameKnowledgeFile(fileId, nextTitle));
		renameOpen = false;
	} catch {
		renameError = true;
	} finally {
		renaming = false;
	}
}

function openExtractedText(id: string) {
	closeMenu();
	reading = readKnowledgeText(id);
}

function openProjects() {
	closeMenu();
	linkStatus = "idle";
	projects = fetchProjects();
}

async function addToProject(projectId: string, fileId: string) {
	linkStatus = "saving";
	try {
		await linkProjectFiles(projectId, [fileId]);
		linkStatus = "done";
	} catch {
		linkStatus = "error";
	}
}
</script>

{#if artifactId || extractedTextId || onDelete}
	<button
		type="button"
		bind:this={trigger}
		class="btn-icon-bare file-panel-options"
		data-testid="file-options-button"
		aria-label={$t("filePreview.options")}
		title={$t("filePreview.options")}
		aria-haspopup="menu"
		aria-expanded={live && open}
		onclick={() => (open = !open)}
	>
		<Ellipsis size={18} strokeWidth={2} aria-hidden="true" />
	</button>
{/if}

{#if live && open}
	<Menu open {trigger} label={$t("filePreview.options")} align="end" onClose={closeMenu}>
		{#if artifactId}
			<button type="button" class="menu-row" role="menuitem" onclick={openRename}>
				<span class="menu-row__icon"><Pencil size={16} aria-hidden="true" /></span>
				<span class="menu-row__label">{$t("sidebar.rename")}</span>
			</button>
			<button type="button" class="menu-row" role="menuitem" onclick={openProjects}>
				<span class="menu-row__icon"><FolderPlus size={16} aria-hidden="true" /></span>
				<span class="menu-row__label">{$t("filePreview.addToProject")}</span>
			</button>
		{/if}
		{#if extractedTextId}
			{@const id = extractedTextId}
			<button type="button" class="menu-row" role="menuitem" onclick={() => openExtractedText(id)}>
				<span class="menu-row__icon"><Eye size={16} aria-hidden="true" /></span>
				<span class="menu-row__label">{$t("knowledge.whatAiSees")}</span>
			</button>
		{/if}
		{#if onDelete}
			<button type="button" class="menu-row" role="menuitem" onclick={() => { closeMenu(); onDelete(); }}>
				<span class="menu-row__icon"><Trash2 size={16} aria-hidden="true" /></span>
				<span class="menu-row__label">{$t("common.delete")}</span>
			</button>
		{/if}
	</Menu>
{/if}

{#if live && reading}
	<DialogShell title={$t("knowledge.whatAiSees")} phonePresentation="sheet" onClose={() => (reading = null)}>
		{#snippet children()}
			{#await reading}
				<p role="status">{$t("knowledge.aiVersionLoading")}</p>
			{:then content}
				{#if content}
					<div class="extracted-file-text">{content}</div>
				{:else}
					<p>{$t("knowledge.aiVersionNoContent")}</p>
				{/if}
			{:catch}
				<p role="alert">{$t("knowledge.aiVersionLoadFailed")}</p>
			{/await}
		{/snippet}
	</DialogShell>
{/if}

{#if live && renameOpen && artifactId}
	{@const fileId = artifactId}
	<DialogShell title={$t("filePreview.renameFile")} phonePresentation="sheet" onClose={() => (renameOpen = false)}>
		{#snippet children()}
			<form class="file-rename-form" onsubmit={(event) => {
				event.preventDefault();
				void renameFile(fileId);
			}}>
				<label for={renameInputId}>{$t("filePreview.displayName")}</label>
				<input id={renameInputId} class="input" type="text" bind:value={nextTitle} maxlength={200} required />
				{#if renameError}
					<p role="alert">{$t("filePreview.renameFailed")}</p>
				{/if}
				<button type="submit" class="btn-primary" disabled={renaming || !nextTitle.trim()}>
					{$t("common.save")}
				</button>
			</form>
		{/snippet}
	</DialogShell>
{/if}

{#if live && projects && artifactId}
	{@const fileId = artifactId}
	<DialogShell title={$t("filePreview.addToProject")} phonePresentation="sheet" onClose={() => (projects = null)}>
		{#snippet children()}
			{#if linkStatus === "done"}
				<p role="status">{$t("filePreview.projectLinked")}</p>
			{:else}
				{#if linkStatus === "error"}
					<p role="alert">{$t("filePreview.projectLinkFailed")}</p>
				{/if}
				{#await projects}
					<p role="status">{$t("filePreview.loadingProjects")}</p>
				{:then choices}
					{#each choices as project (project.id)}
						<button type="button" class="btn-secondary project-choice"
							disabled={linkStatus === "saving"} onclick={() => void addToProject(project.id, fileId)}>
							{project.name}
						</button>
					{:else}
						<p>{$t("filePreview.noProjects")}</p>
					{/each}
				{:catch}
					<p role="alert">{$t("filePreview.projectsFailed")}</p>
				{/await}
			{/if}
		{/snippet}
	</DialogShell>
{/if}

<style>
	.file-panel-options {
		flex: none;
	}

	.extracted-file-text {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.file-rename-form {
		display: grid;
		gap: 0.5rem;
	}

	.project-choice {
		width: 100%;
		min-height: 44px;
		margin-bottom: 0.25rem;
	}
</style>
