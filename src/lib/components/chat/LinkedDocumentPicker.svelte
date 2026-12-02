<script lang="ts">
import X from "@lucide/svelte/icons/x";
import { untrack } from "svelte";
import FileTypeIcon from "$lib/components/ui/FileTypeIcon.svelte";
import { t } from "$lib/i18n";
import { getCategory } from "$lib/shared/file-types";
import { focusTrap } from "$lib/utils/focus-trap";
import { portalToBody } from "$lib/utils/portal";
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

function handleBackdropPointerDown(event: PointerEvent) {
	if (event.target === event.currentTarget) {
		onCancel();
	}
}

// Tab/Shift+Tab wrapping and the "focus escaped -> pull back to the first
// element" rule now live in the shared utility; this dialog never restores
// focus on close (it never has), so `restoreFocusOnCleanup` is left unset.
const dialogFocusTrap = focusTrap({
	onEscape: () => onCancel(),
	focus: { target: () => searchInput },
});

$effect(() => {
	if (documents.length === 0 || selected.length === 0) return;
	const canonical = canonicalizeSelectedSources(selected);
	if (!linkedSourcesEqual(selected, canonical)) {
		selected = canonical;
	}
});
</script>

<!-- Moved to <body>, like every other full-viewport surface in the composer.
     `position: fixed` is only fixed to the VIEWPORT while no ancestor is
     transformed, and the landing page centres its composer with
     `translateY(-50%)` — so this backdrop was laid out against that layer
     instead: 390x401 starting 221px down a 390x844 screen, with the picker
     itself floating 231px above the bottom edge and the page to either side
     of it undimmed and still tappable. The rest of the redesign's sheets were
     moved out for exactly this; the Library picker is reached from the new
     attach sheet's Library row, and was missed. -->
<div
	class="linked-document-backdrop"
	role="presentation"
	use:portalToBody
	onpointerdown={handleBackdropPointerDown}
>
	<div
		{@attach dialogFocusTrap}
		class="linked-document-picker"
		role="dialog"
		aria-modal="true"
		aria-labelledby="linked-document-picker-title"
	>
		<header class="linked-document-picker__header">
			<div>
				<h2 id="linked-document-picker-title">{$t('linkedSources.picker.title')}</h2>
				<p>{$t('linkedSources.picker.description')}</p>
			</div>
			<button
				type="button"
				class="linked-document-picker__icon-button"
				aria-label={$t('linkedSources.picker.close')}
				onclick={onCancel}
			>
				<X size={16} strokeWidth={2} aria-hidden="true" />
			</button>
		</header>

		<label class="linked-document-picker__search">
			<span>{$t('linkedSources.picker.searchLabel')}</span>
			<input
				bind:this={searchInput}
				type="search"
				bind:value={query}
				placeholder={$t('linkedSources.picker.searchPlaceholder')}
			/>
		</label>

		{#if selected.length + selectedPictures.length > 0}
			<ul class="linked-document-picker__selected" aria-label={$t('linkedSources.selectedList')}>
				{#each [...selected, ...selectedPictures] as source (source.displayArtifactId)}
					<li class="linked-document-picker__selected-chip">
						<span>{source.name}</span>
						<button
							type="button"
							class="linked-document-picker__chip-remove"
							aria-label={$t('linkedSources.removeA11y', { name: source.name })}
							onclick={() => removeSelected(source.displayArtifactId)}
						>
							<X size={12} strokeWidth={2} aria-hidden="true" />
						</button>
					</li>
				{/each}
			</ul>
		{/if}

		<div class="linked-document-picker__list" role="group" aria-label={$t('linkedSources.picker.results')}>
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
					<label class="linked-document-picker__row" class:selected={isSelected(document)}>
						<input
							type="checkbox"
							checked={isSelected(document)}
							aria-label={document.name}
							onchange={() => toggleDocument(document)}
						/>
						<span class="linked-document-picker__row-mark" aria-hidden="true">
							{#if thumbnail}
								<img src={thumbnail} alt="" loading="lazy" data-testid="library-row-thumbnail" />
							{:else}
								<FileTypeIcon category={getCategory(document.name, document.mimeType)} size={18} />
							{/if}
						</span>
						<span class="linked-document-picker__row-copy">
							<span>{document.name}</span>
							<span>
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
					</label>
				{/each}
			{/if}
		</div>

		<footer class="linked-document-picker__footer">
			<button type="button" class="linked-document-picker__secondary" onclick={onCancel}>
				{$t('common.cancel')}
			</button>
			<button type="button" class="linked-document-picker__primary" onclick={applySelection}>
				{$t('linkedSources.picker.apply')}
			</button>
		</footer>
	</div>
</div>

<style>
	.linked-document-backdrop {
		position: fixed;
		inset: 0;
		z-index: var(--z-menu);
		display: flex;
		align-items: flex-end;
		justify-content: center;
		/* The one scrim recipe, not a fifth one: `--scrim` exists because the
		   app had grown a different dimming colour per sheet, and this was the
		   blue-tinted one. */
		background: var(--scrim);
		padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right))
			max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
		backdrop-filter: blur(6px);
	}

	.linked-document-picker {
		width: min(600px, 100%);
		max-height: min(680px, calc(100dvh - 24px - env(safe-area-inset-top) - env(safe-area-inset-bottom)));
		display: flex;
		flex-direction: column;
		gap: 12px;
		border: 1px solid color-mix(in srgb, var(--border-default) 82%, var(--accent) 18%);
		border-radius: 12px;
		background: color-mix(in srgb, var(--surface-overlay) 94%, var(--surface-page) 6%);
		box-shadow:
			0 24px 60px rgb(15 23 42 / 0.28),
			0 1px 0 color-mix(in srgb, white 35%, transparent 65%) inset;
		padding: 16px;
		color: var(--text-primary);
		animation: pickerIn 160ms cubic-bezier(0.22, 1, 0.36, 1);
	}

	.linked-document-picker__header,
	.linked-document-picker__footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
	}

	.linked-document-picker__header h2 {
		margin: 0;
		font-size: var(--text-base);
		font-weight: 650;
		color: var(--text-primary);
	}

	.linked-document-picker__header p {
		margin: 3px 0 0;
		color: var(--text-muted);
		font-size: var(--text-sm);
	}

	.linked-document-picker__icon-button {
		width: 32px;
		height: 32px;
		display: inline-grid;
		place-items: center;
		flex: 0 0 auto;
		border: 1px solid color-mix(in srgb, var(--border-default) 82%, transparent 18%);
		border-radius: 8px;
		background: color-mix(in srgb, var(--surface-elevated) 76%, transparent 24%);
		color: var(--text-muted);
		cursor: pointer;
		transition:
			background-color var(--duration-standard) var(--ease-out),
			border-color var(--duration-standard) var(--ease-out),
			color var(--duration-standard) var(--ease-out),
			transform var(--duration-standard) var(--ease-out);
	}

	.linked-document-picker__icon-button:hover,
	.linked-document-picker__icon-button:focus-visible {
		border-color: color-mix(in srgb, var(--accent) 42%, var(--border-default) 58%);
		background: color-mix(in srgb, var(--accent) 12%, var(--surface-elevated) 88%);
		color: var(--accent);
		transform: translateY(-1px);
	}

	.linked-document-picker__icon-button:focus-visible {
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--focus-ring) 36%, transparent 64%);
		outline: none;
	}

	.linked-document-picker__search {
		display: grid;
		gap: 6px;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--text-muted);
	}

	.linked-document-picker__search input {
		width: 100%;
		border: 1px solid color-mix(in srgb, var(--border-default) 82%, transparent 18%);
		border-radius: 8px;
		background: color-mix(in srgb, var(--surface-page) 74%, var(--surface-elevated) 26%);
		padding: 10px 12px;
		color: var(--text-primary);
		transition:
			border-color var(--duration-standard) var(--ease-out),
			box-shadow var(--duration-standard) var(--ease-out),
			background-color var(--duration-standard) var(--ease-out);
	}

	.linked-document-picker__search input::placeholder {
		color: var(--text-muted);
	}

	.linked-document-picker__search input:focus {
		border-color: var(--accent);
		background: var(--surface-overlay);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent 82%);
		outline: none;
	}

	.linked-document-picker__selected {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.linked-document-picker__selected-chip {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		max-width: 100%;
		border: 1px solid color-mix(in srgb, var(--accent) 36%, var(--border-default) 64%);
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 10%, var(--surface-elevated) 90%);
		padding: 4px 6px 4px 10px;
		font-size: var(--text-xs);
		color: var(--text-primary);
	}

	.linked-document-picker__chip-remove {
		width: 1.45rem;
		height: 1.45rem;
		display: inline-grid;
		place-items: center;
		flex-shrink: 0;
		border: 0;
		border-radius: 999px;
		background: color-mix(in srgb, var(--surface-page) 68%, transparent 32%);
		color: var(--text-muted);
		cursor: pointer;
		font-size: var(--text-2xs);
		font-weight: 650;
		transition:
			background-color var(--duration-standard) var(--ease-out),
			color var(--duration-standard) var(--ease-out),
			transform var(--duration-standard) var(--ease-out);
	}

	.linked-document-picker__chip-remove:hover,
	.linked-document-picker__chip-remove:focus-visible {
		background: color-mix(in srgb, var(--accent) 18%, var(--surface-page) 82%);
		color: var(--accent);
		transform: translateY(-1px);
	}

	.linked-document-picker__chip-remove:focus-visible {
		box-shadow: 0 0 0 2px color-mix(in srgb, var(--focus-ring) 36%, transparent 64%);
		outline: none;
	}

	.linked-document-picker__selected-chip span {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.linked-document-picker__list {
		min-height: 160px;
		overflow: auto;
		border: 1px solid color-mix(in srgb, var(--border-default) 72%, transparent 28%);
		border-radius: 8px;
		background: color-mix(in srgb, var(--surface-page) 72%, var(--surface-elevated) 28%);
	}

	.linked-document-picker__row {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 10px 12px;
		border-bottom: 1px solid color-mix(in srgb, var(--border-subtle) 82%, transparent 18%);
		cursor: pointer;
		transition:
			background-color var(--duration-standard) var(--ease-out),
			border-color var(--duration-standard) var(--ease-out);
	}

	.linked-document-picker__row:last-child {
		border-bottom: 0;
	}

	.linked-document-picker__row:hover,
	.linked-document-picker__row:focus-within {
		background: color-mix(in srgb, var(--surface-overlay) 94%, var(--accent) 6%);
	}

	.linked-document-picker__row.selected {
		background: color-mix(in srgb, var(--accent) 12%, var(--surface-elevated) 88%);
	}

	.linked-document-picker__row input {
		width: 1rem;
		height: 1rem;
		margin-top: 0.1rem;
		accent-color: var(--accent);
	}

	.linked-document-picker__row-mark {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: 0 0 auto;
		width: 40px;
		height: 40px;
		overflow: hidden;
		border-radius: var(--radius-sm);
		background: var(--surface-elevated);
		color: var(--text-muted);
	}

	.linked-document-picker__row-mark img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.linked-document-picker__row-copy {
		display: grid;
		gap: 2px;
		min-width: 0;
		font-size: var(--text-sm);
	}

	.linked-document-picker__row-copy span:first-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text-primary);
		font-weight: 550;
	}

	.linked-document-picker__row-copy span:last-child,
	.linked-document-picker__state {
		color: var(--text-muted);
		font-size: var(--text-xs);
	}

	.linked-document-picker__state {
		margin: 0;
		padding: 20px 12px;
		text-align: center;
	}

	.linked-document-picker__state--error {
		color: var(--danger);
	}

	.linked-document-picker__secondary,
	.linked-document-picker__primary {
		border: 1px solid transparent;
		border-radius: 8px;
		padding: 9px 12px;
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		transition:
			background-color var(--duration-standard) var(--ease-out),
			border-color var(--duration-standard) var(--ease-out),
			box-shadow var(--duration-standard) var(--ease-out),
			color var(--duration-standard) var(--ease-out),
			transform var(--duration-standard) var(--ease-out);
	}

	.linked-document-picker__secondary {
		border-color: color-mix(in srgb, var(--border-default) 82%, transparent 18%);
		background: color-mix(in srgb, var(--surface-elevated) 72%, transparent 28%);
		color: var(--text-primary);
	}

	.linked-document-picker__primary {
		border-color: var(--accent);
		background: var(--accent);
		color: var(--accent-contrast);
	}

	.linked-document-picker__secondary:hover,
	.linked-document-picker__secondary:focus-visible {
		border-color: color-mix(in srgb, var(--accent) 40%, var(--border-default) 60%);
		background: color-mix(in srgb, var(--accent) 10%, var(--surface-elevated) 90%);
		color: var(--accent);
		transform: translateY(-1px);
	}

	.linked-document-picker__primary:hover,
	.linked-document-picker__primary:focus-visible {
		border-color: var(--accent-hover);
		background: var(--accent-hover);
		transform: translateY(-1px);
	}

	.linked-document-picker__secondary:focus-visible,
	.linked-document-picker__primary:focus-visible {
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--focus-ring) 24%, transparent 76%);
		outline: none;
	}

	.linked-document-picker__secondary:active,
	.linked-document-picker__primary:active,
	.linked-document-picker__icon-button:active,
	.linked-document-picker__chip-remove:active {
		transform: translateY(0);
	}

	:global(.dark) .linked-document-backdrop {
		background: rgb(0 0 0 / 0.48);
	}

	:global(.dark) .linked-document-picker {
		background: color-mix(in srgb, var(--surface-overlay) 92%, var(--surface-page) 8%);
		box-shadow:
			0 24px 64px rgb(0 0 0 / 0.54),
			0 1px 0 color-mix(in srgb, white 8%, transparent 92%) inset;
	}

	:global(.dark) .linked-document-picker__list {
		background: color-mix(in srgb, var(--surface-page) 62%, var(--surface-elevated) 38%);
	}

	:global(.dark) .linked-document-picker__chip-remove {
		background: color-mix(in srgb, var(--surface-elevated) 72%, transparent 28%);
	}

	@keyframes pickerIn {
		from {
			opacity: 0;
			transform: translateY(0.5rem) scale(0.985);
		}
		to {
			opacity: 1;
			transform: translateY(0) scale(1);
		}
	}

	@media (min-width: 768px) {
		.linked-document-backdrop {
			align-items: center;
		}
	}

	@media (max-width: 640px) {
		.linked-document-backdrop {
			background: rgb(15 23 42 / 0.34);
			padding-top: max(10px, env(safe-area-inset-top));
		}

		.linked-document-picker {
			width: 100%;
			max-height: min(76dvh, calc(100dvh - 20px - env(safe-area-inset-top) - env(safe-area-inset-bottom)));
			border-radius: 12px 12px 10px 10px;
			padding: 12px;
		}

		.linked-document-picker__header {
			align-items: flex-start;
		}

		.linked-document-picker__header p {
			display: none;
		}

		.linked-document-picker__list {
			min-height: 0;
			max-height: 42dvh;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.linked-document-picker,
		.linked-document-picker__icon-button,
		.linked-document-picker__chip-remove,
		.linked-document-picker__secondary,
		.linked-document-picker__primary,
		.linked-document-picker__row {
			animation: none;
			transition: none;
		}
	}
</style>
