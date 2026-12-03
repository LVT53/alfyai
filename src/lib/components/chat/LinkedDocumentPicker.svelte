<script lang="ts">
import X from "@lucide/svelte/icons/x";
import { onMount, untrack } from "svelte";
import FileTypeIcon from "$lib/components/ui/FileTypeIcon.svelte";
import { t } from "$lib/i18n";
import { getCategory } from "$lib/shared/file-types";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import {
	isPromptReadyWorkingDocument,
	linkedContextSourceArtifactIds,
	linkedContextSourcesOverlap,
	toCanonicalLinkedContextSource,
	workingDocumentMatchesLinkedContextSource,
} from "$lib/services/working-document-identity";
import type { KnowledgeDocumentItem } from "$lib/server/services/knowledge/types";
import type { LinkedContextSource } from "$lib/server/services/linked-context-sources";
import { attachmentThumbnailUrl } from "./composer-chip-presentation";

let {
	documents,
	selectedSources = [],
	initialQuery = "",
	loading = false,
	error = "",
	onApply,
	onAddPictures,
	onCancel,
}: {
	documents: KnowledgeDocumentItem[];
	selectedSources?: LinkedContextSource[];
	initialQuery?: string;
	loading?: boolean;
	error?: string;
	onApply: (sources: LinkedContextSource[]) => void;
	/** The photos picked: they join the message as pictures, where documents are linked. */
	onAddPictures?: ((documents: KnowledgeDocumentItem[]) => void) | undefined;
	onCancel: () => void;
} = $props();

let searchInput = $state<HTMLInputElement | null>(null);
let query = $state(untrack(() => initialQuery));
let selected = $state<LinkedContextSource[]>(
	untrack(() => canonicalizeSelectedSources(selectedSources)),
);

/** Photos picked: Alfy sees these, while a link gives it only a document's text. */
let selectedPictures = $state.raw<KnowledgeDocumentItem[]>([]);

let pickableDocuments = $derived(documents.filter(isPickable));
let filteredDocuments = $derived.by(() => {
	const normalizedQuery = query.trim().toLowerCase();
	if (!normalizedQuery) return pickableDocuments;
	return pickableDocuments.filter((document) =>
		[document.name, document.summary ?? "", document.mimeType ?? ""]
			.join(" ")
			.toLowerCase()
			.includes(normalizedQuery),
	);
});

function isPromptReadyDocument(document: KnowledgeDocumentItem): boolean {
	return (
		document.type !== "normalized_document" &&
		isPromptReadyWorkingDocument(document)
	);
}

/** An uploaded photo. A picture a chat produced has no stored upload to show a model, so it stays a link. */
function isPicture(document: KnowledgeDocumentItem): boolean {
	return (
		Boolean(onAddPictures) &&
		document.type !== "normalized_document" &&
		document.documentOrigin !== "generated" &&
		getCategory(document.name, document.mimeType) === "image"
	);
}

function rowThumbnail(document: KnowledgeDocumentItem): string | null {
	return attachmentThumbnailUrl({
		id: document.displayArtifactId,
		name: document.name,
		mimeType: document.generatedFileMimeType ?? document.mimeType,
	});
}

function isPickable(document: KnowledgeDocumentItem): boolean {
	return isPicture(document) || isPromptReadyDocument(document);
}

function isPromptReadySource(source: LinkedContextSource): boolean {
	return (
		typeof source.promptArtifactId === "string" &&
		source.promptArtifactId.length > 0
	);
}

function toLinkedSource(document: KnowledgeDocumentItem): LinkedContextSource {
	return toCanonicalLinkedContextSource(document);
}

function sourceMatchesDocument(
	source: LinkedContextSource,
	document: KnowledgeDocumentItem,
): boolean {
	return workingDocumentMatchesLinkedContextSource(document, source);
}

function sourceOverlapsSource(
	left: LinkedContextSource,
	right: LinkedContextSource,
): boolean {
	return linkedContextSourcesOverlap(left, right);
}

function canonicalizeSource(source: LinkedContextSource): LinkedContextSource {
	const document = documents.find((entry) =>
		sourceMatchesDocument(source, entry),
	);
	if (!document || !isPromptReadyDocument(document)) {
		return { ...source, familyArtifactIds: [...source.familyArtifactIds] };
	}
	return toLinkedSource(document);
}

function canonicalizeSelectedSources(
	sources: LinkedContextSource[],
): LinkedContextSource[] {
	const result: LinkedContextSource[] = [];
	for (const source of sources) {
		if (!isPromptReadySource(source)) continue;
		const canonical = canonicalizeSource(source);
		const existingIndex = result.findIndex((entry) =>
			sourceOverlapsSource(entry, canonical),
		);
		if (existingIndex >= 0) {
			result[existingIndex] = canonical;
		} else {
			result.push(canonical);
		}
	}
	return result;
}

function linkedSourceKey(source: LinkedContextSource): string {
	return [
		source.displayArtifactId,
		source.promptArtifactId ?? "",
		linkedContextSourceArtifactIds(source).join(","),
		source.name,
		source.mimeType ?? "",
		source.documentOrigin ?? "",
	].join("|");
}

function linkedSourcesEqual(
	left: LinkedContextSource[],
	right: LinkedContextSource[],
): boolean {
	if (left.length !== right.length) return false;
	return left.every(
		(source, index) =>
			linkedSourceKey(source) === linkedSourceKey(right[index]),
	);
}

function isSelected(document: KnowledgeDocumentItem): boolean {
	if (isPicture(document)) {
		return selectedPictures.some(
			(picture) => picture.displayArtifactId === document.displayArtifactId,
		);
	}
	return selected.some((source) => sourceMatchesDocument(source, document));
}

function toggleDocument(document: KnowledgeDocumentItem) {
	if (isPicture(document)) {
		selectedPictures = isSelected(document)
			? selectedPictures.filter(
					(picture) => picture.displayArtifactId !== document.displayArtifactId,
				)
			: [...selectedPictures, document];
		// A photo linked before this picker took pictures: the picture replaces the link.
		selected = selected.filter(
			(source) => !sourceMatchesDocument(source, document),
		);
		return;
	}
	if (isSelected(document)) {
		selected = selected.filter(
			(source) => !sourceMatchesDocument(source, document),
		);
		return;
	}
	selected = canonicalizeSelectedSources([
		...selected,
		toLinkedSource(document),
	]);
}

function removeSelected(displayArtifactId: string) {
	selectedPictures = selectedPictures.filter(
		(picture) => picture.displayArtifactId !== displayArtifactId,
	);
	selected = selected.filter(
		(source) => source.displayArtifactId !== displayArtifactId,
	);
}

function applySelection() {
	onAddPictures?.(selectedPictures);
	onApply(canonicalizeSelectedSources(selected));
}

onMount(() => searchInput?.focus({ preventScroll: true }));

$effect(() => {
	if (documents.length === 0 || selected.length === 0) return;
	const canonical = canonicalizeSelectedSources(selected);
	if (!linkedSourcesEqual(selected, canonical)) {
		selected = canonical;
	}
});
</script>

<DialogShell
	title={$t('linkedSources.picker.title')}
	titleVisuallyHidden
	onClose={onCancel}
	phonePresentation="sheet"
	scrollPanel
	maxWidthClass="max-w-[600px]"
>
	<div class="library-content">
		<header class="library-heading">
			<div>
				<h2 class="dialog-title">{$t('linkedSources.picker.title')}</h2>
				<p class="dialog-desc">{$t('linkedSources.picker.description')}</p>
			</div>
			<button
				type="button"
				class="btn-icon-bare"
				aria-label={$t('linkedSources.picker.close')}
				onclick={onCancel}
			>
				<X size={16} strokeWidth={2} aria-hidden="true" />
			</button>
		</header>

		<label class="field">
			<span>{$t('linkedSources.picker.searchLabel')}</span>
			<input
				class="input"
				bind:this={searchInput}
				type="search"
				bind:value={query}
				placeholder={$t('linkedSources.picker.searchPlaceholder')}
			/>
		</label>

		{#if selected.length + selectedPictures.length > 0}
			<ul class="library-selected" aria-label={$t('linkedSources.selectedList')}>
				{#each [...selected, ...selectedPictures] as source (source.displayArtifactId)}
					<li class="chip linked-document-picker__selected-chip">
						<span>{source.name}</span>
						<button
							type="button"
							class="btn-icon-bare btn-sm"
							aria-label={$t('linkedSources.removeA11y', { name: source.name })}
							onclick={() => removeSelected(source.displayArtifactId)}
						>
							<X size={12} strokeWidth={2} aria-hidden="true" />
						</button>
					</li>
				{/each}
			</ul>
		{/if}

		<div class="list" data-kit role="group" aria-label={$t('linkedSources.picker.results')}>
			{#if loading}
				<p class="linked-document-picker__state" role="status">{$t('linkedSources.picker.loading')}</p>
			{:else if error}
				<p class="linked-document-picker__state linked-document-picker__state--error" role="alert">{error}</p>
			{:else if pickableDocuments.length === 0}
				<p class="linked-document-picker__state">{$t('linkedSources.picker.empty')}</p>
			{:else if filteredDocuments.length === 0}
				<p class="linked-document-picker__state">{$t('linkedSources.picker.noMatches')}</p>
			{:else}
				{#each filteredDocuments as document (document.displayArtifactId)}
					{@const thumbnail = rowThumbnail(document)}
					<label class="list-row list-row--wrap">
						<span class="list-main">
							<input
								class="checkbox"
								type="checkbox"
								checked={isSelected(document)}
								aria-label={document.name}
								onchange={() => toggleDocument(document)}
							/>
							<span class="list-lead linked-document-picker__row-mark" aria-hidden="true">
								{#if thumbnail}
									<img src={thumbnail} alt="" loading="lazy" data-testid="library-row-thumbnail" />
								{:else}
									<FileTypeIcon category={getCategory(document.name, document.mimeType)} size={18} />
								{/if}
							</span>
							<span class="list-text">
								<span class="list-title">{document.name}</span>
								<span class="list-meta">
									{#if isPicture(document)}
										{$t('linkedSources.type.picture')}
									{:else}
										{document.documentOrigin === 'generated'
											? $t('linkedSources.type.generated')
											: $t('linkedSources.type.uploaded')}
										{#if document.promptArtifactId}
											 · {$t('linkedSources.promptReady')}
										{/if}
									{/if}
								</span>
							</span>
						</span>
					</label>
				{/each}
			{/if}
		</div>
	</div>
	{#snippet footer()}
		<button type="button" class="btn-secondary" onclick={onCancel}>{$t('common.cancel')}</button>
		<button type="button" class="btn-primary" onclick={applySelection}>{$t('linkedSources.picker.apply')}</button>
	{/snippet}
</DialogShell>

<style>
	.library-content { display: grid; gap: var(--space-md); }
	.library-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--space-sm); }
	.library-selected { display: flex; flex-wrap: wrap; gap: var(--space-xs); padding: 0; list-style: none; }
	.linked-document-picker__selected-chip { max-width: 100%; }
	.linked-document-picker__selected-chip > span { overflow: hidden; text-overflow: ellipsis; }
	.linked-document-picker__row-mark img { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
	.linked-document-picker__state { padding-block: var(--space-md); color: var(--text-secondary); }
	.linked-document-picker__state--error { color: var(--danger); }
</style>
