<script lang="ts">
/**
 * Add from library (mockup §M5) — pick documents the library already holds.
 *
 * The list is the library's own list, read through the library's own call: a
 * project does not get a second, project-shaped view of the library, because
 * then the two would drift about what exists. Linking copies nothing, so the
 * picker never renames, moves or re-uploads anything — it only records that
 * the project knows the document.
 *
 * A document the project already knows is *shown*, greyed and marked rather
 * than hidden: hiding it would make "where is my file?" the reaction to a list
 * that silently omits things, and a checkbox that silently does nothing is
 * worse than a disabled one that says why.
 */
import { Library, Search } from "@lucide/svelte";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import ScopeToken from "$lib/components/instructions/ScopeToken.svelte";
import FileTypeIcon from "$lib/components/ui/FileTypeIcon.svelte";
import { fetchKnowledgeLibrary } from "$lib/client/api/knowledge";
import type { KnowledgeDocumentItem } from "$lib/server/services/knowledge/types";
import { dismissToast, showToast } from "$lib/stores/toast";
import { t } from "$lib/i18n";
import { getCategory } from "$lib/shared/file-types";
import { untrack } from "svelte";

interface Props {
	open: boolean;
	projectName: string;
	/** Ids the project already knows — shown, marked and not selectable. */
	linkedArtifactIds: string[];
	/** Adds the selection. Rejects on failure; the dialog reports it. */
	onLink: (artifactIds: string[]) => Promise<unknown>;
	/** The link is written: the caller refreshes and closes this dialog. */
	onLinked: () => void | Promise<void>;
	onClose: () => void;
}

let { open, projectName, linkedArtifactIds, onLink, onLinked, onClose }: Props =
	$props();

let searchQuery = $state("");
let documents = $state<KnowledgeDocumentItem[] | null>(null);
let loadState = $state<"loading" | "ready" | "failed">("loading");
let selectedIds = $state<string[]>([]);
let linking = $state(false);
let linkErrorToast: string | undefined;

const linkedIds = $derived(new Set(linkedArtifactIds));

const visibleDocuments = $derived.by(() => {
	const all = documents ?? [];
	const query = searchQuery.trim().toLowerCase();
	if (!query) return all;
	return all.filter((document) => document.name.toLowerCase().includes(query));
});

/**
 * Whether the library itself holds nothing. The list the picker renders is the
 * *filtered* one, so `visibleDocuments` being empty cannot answer this: an
 * empty library and a query that matched nothing are two different sentences,
 * and only the library can say which one applies.
 */
const libraryIsEmpty = $derived((documents?.length ?? 0) === 0);

const selectedCount = $derived(selectedIds.length);
const confirmLabel = $derived(
	selectedCount === 1
		? $t("projects.filesAddCountOne")
		: $t("projects.filesAddCount", { count: selectedCount }),
);

function isSelected(artifactId: string): boolean {
	return selectedIds.includes(artifactId);
}

function toggle(artifactId: string, checked: boolean): void {
	if (linkedIds.has(artifactId)) return;
	selectedIds = checked
		? [...selectedIds, artifactId]
		: selectedIds.filter((id) => id !== artifactId);
}

async function loadLibrary(): Promise<void> {
	loadState = "loading";
	try {
		const library = await fetchKnowledgeLibrary();
		documents = library.documents;
		loadState = "ready";
	} catch {
		documents = null;
		loadState = "failed";
	}
}

async function confirm(): Promise<void> {
	if (!open || selectedCount === 0 || linking) return;
	if (linkErrorToast) dismissToast(linkErrorToast);
	linking = true;
	try {
		await onLink([...selectedIds]);
		await onLinked();
	} catch {
		if (!open) return;
		linkErrorToast = showToast({
			message: $t("projects.filesLinkFailed"),
			type: "error",
			actionLabel: $t("common.retry"),
			onAction: () => void confirm(),
		});
	} finally {
		linking = false;
	}
}

// Opened afresh each time: a selection or a query left over from the last open
// would add documents nobody chose this time.
$effect(() => {
	if (!open) return;
	untrack(() => {
		searchQuery = "";
		selectedIds = [];
	});
	void loadLibrary();
	return () => {
		if (linkErrorToast) dismissToast(linkErrorToast);
		linkErrorToast = undefined;
	};
});
</script>

{#if open}
	<DialogShell
		title={$t("projects.filesAddFromLibrary")}
		onClose={onClose}
		maxWidthClass="max-w-[560px]"
		zIndexClass="z-dialog"
		phonePresentation="sheet"
	>
		<div class="picker-head">
			<ScopeToken scope={{ kind: "project", name: projectName }} />
		</div>

		<div class="search picker-search">
			<Search size={14} strokeWidth={1.9} aria-hidden="true" />
			<input
				type="search"
				class="input--bare"
				data-testid="add-from-library-search"
				bind:value={searchQuery}
				placeholder={$t("projects.filesLibrarySearch")}
				aria-label={$t("projects.filesLibrarySearch")}
			/>
		</div>

		<div class="list picker-list">
			{#if loadState === "loading"}
				<p class="picker-empty">{$t("common.loading")}</p>
			{:else if loadState === "failed"}
				<!-- A read that failed is not an empty library, and the list says so
				     rather than claiming there is nothing to add. -->
				<p class="picker-empty" role="alert">
					{$t("projects.filesLoadFailed")}
				</p>
			{:else if visibleDocuments.length === 0}
				<p class="picker-empty">
					{#if libraryIsEmpty}
						{$t("projects.filesEmpty")}
					{:else}
						<!-- The library holds documents; the query hid every one of them.
						     An empty query cannot filter a non-empty list down to
						     nothing, so this branch is reached only with a search. -->
						{$t("projects.filesNoMatch")}
					{/if}
				</p>
			{:else}
				{#each visibleDocuments as document (document.id)}
					{@const alreadyLinked = linkedIds.has(document.displayArtifactId)}
					<label
						class="list-row list-row--wrap"
						
						data-testid="add-from-library-row"
					>
						<span class="list-main">
						<input
							class="checkbox" type="checkbox"
							data-testid="add-from-library-checkbox"
							disabled={alreadyLinked}
							checked={isSelected(document.displayArtifactId)}
							onchange={(event) =>
								toggle(
									document.displayArtifactId,
									(event.currentTarget as HTMLInputElement).checked,
								)}
						/>
						<span class="list-lead">
							<FileTypeIcon
								category={getCategory(document.name, document.mimeType)}
								size={16}
							/>
						</span>
						<span class="list-title">{document.name}</span>
						{#if alreadyLinked}
							<span class="pill"
								>{$t("projects.filesAlreadyAdded")}</span
							>
						{/if}
					</span>
					</label>
				{/each}
			{/if}
		</div>

		{#snippet footer()}
			<button type="button" class="btn-secondary" onclick={onClose}
				>{$t("common.cancel")}</button
			>
			<button
				type="button"
				class="btn-primary"
				data-testid="add-from-library-confirm"
				disabled={selectedCount === 0 || linking}
				onclick={() => void confirm()}
			>
				<Library size={14} strokeWidth={1.9} aria-hidden="true" />
				{confirmLabel}
			</button>
		{/snippet}
	</DialogShell>
{/if}

<style>
	.picker-head {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 12px;
	}

	.picker-search {margin-bottom: var(--space-sm);}
	.picker-list {max-height: 46vh;overflow: auto;}
	.picker-empty {
		margin: 0;
		padding: 18px 12px;
		font-size: 13px;
		color: var(--text-muted);
	}

</style>
