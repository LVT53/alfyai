<script lang="ts">
import { ChevronLeft } from "@lucide/svelte";
import { tick } from "svelte";
import { ApiError } from "$lib/client/api/http";
import { fetchDocumentPreviewText, listFileHistory, restoreFileVersion } from "$lib/client/api/knowledge";
import { t } from "$lib/i18n";
import type { GeneratedFileVersion } from "$lib/server/services/knowledge/store/generated-file-history";
import { determinePreviewFileType } from "$lib/utils/file-preview";
import { computeSideBySideDiff, summarizeTextComparison } from "$lib/utils/text-compare";
import { uiLanguage } from "$lib/stores/settings";
import DocumentPreviewRenderer from "./DocumentPreviewRenderer.svelte";

let { artifactId, onOpenVersion }: {
	artifactId: string;
	onOpenVersion?: (version: GeneratedFileVersion) => void;
} = $props();

let history = $derived(listFileHistory(artifactId));
let selection = $state<GeneratedFileVersion | null>(null);
let comparison = $state<ReturnType<typeof compareText> | null>(null);
let versions = $state<GeneratedFileVersion[] | null>(null);
let restoring = $state(false);
let restoreError = $state<"conflict" | "failed" | null>(null);
let restoredVersion = $state<number | null>(null);
let dateFormatter = $derived(new Intl.DateTimeFormat($uiLanguage, { dateStyle: "medium", timeStyle: "short" }));
let historyHeading = $state<HTMLElement>();
let comparisonHeading = $state<HTMLElement>();

function previewUrl(version: GeneratedFileVersion) {
	return `/api/knowledge/${encodeURIComponent(version.id)}/preview`;
}

async function compareText(earlier: GeneratedFileVersion, current: GeneratedFileVersion) {
	const [before, now] = await Promise.all([
		fetchDocumentPreviewText(previewUrl(earlier)),
		fetchDocumentPreviewText(previewUrl(current)),
	]);
	// The line-diff algorithm uses a matrix. Large files fall back to their
	// ordinary previews so compare never allocates a matrix for an entire log.
	if (before.length > 200_000 || now.length > 200_000) return null;
	if (before.split("\n").length > 1000 || now.split("\n").length > 1000) return null;
	return { ...computeSideBySideDiff(now, before), summary: summarizeTextComparison(now, before) };
}

function showComparison(earlier: GeneratedFileVersion, current: GeneratedFileVersion) {
	selection = earlier;
	comparison = [earlier, current].every(
		(version) => determinePreviewFileType(version.mimeType, version.filename) === "text",
	) ? compareText(earlier, current) : null;
	void tick().then(() => comparisonHeading?.focus());
}

function backToHistory() {
	selection = null;
	comparison = null;
	void tick().then(() => historyHeading?.focus());
}

async function restore(version: GeneratedFileVersion, current: GeneratedFileVersion) {
	if (restoring) return;
	restoring = true;
	restoreError = null;
	try {
		const response = await restoreFileVersion(artifactId, version.id, current.id);
		versions = response.versions;
		restoredVersion = response.versions[0]?.version ?? null;
		backToHistory();
	} catch (error) {
		if (error instanceof ApiError && error.status === 409) {
			history = listFileHistory(artifactId);
			versions = null;
			restoreError = "conflict";
			backToHistory();
		} else {
			restoreError = "failed";
		}
	} finally {
		restoring = false;
	}
}
</script>

{#snippet renderComparison(before: GeneratedFileVersion, now: GeneratedFileVersion, diff: Awaited<ReturnType<typeof compareText>>)}
	<div class="comparison">
		{#each [before, now] as version (version.id)}
			<div class="comparison-column">
				<h4>{version === now ? $t("artifacts.history.now") : $t("artifacts.history.versionFine", { n: version.version })}</h4>
				{#if diff}
					<pre>{#each version === now ? diff.leftLines : diff.rightLines as line}<span class:added={line.type === "add"} class:removed={line.type === "remove"}><span aria-hidden="true">{line.type === "add" ? "+" : line.type === "remove" ? "−" : " "}</span> {line.text || " "}</span>{/each}</pre>
				{:else}
					<div class="comparison-preview">
						<DocumentPreviewRenderer
							open
							artifactId={version.id}
							filename={version.filename}
							mimeType={version.mimeType}
							downloadUrl={`/api/knowledge/${encodeURIComponent(version.id)}/download`}
						/>
					</div>
				{/if}
			</div>
		{/each}
	</div>
{/snippet}

<div class="file-history" data-testid="file-history">
	{#await history}
		<p role="status">{$t("fileHistory.loading")}</p>
	{:then response}
		{@const entries = versions ?? response.versions}
		{@const current = entries[0]}
		{#if restoreError}
			<p role="alert">{$t(restoreError === "conflict" ? "fileHistory.conflict" : "fileHistory.restoreFailed")}</p>
		{/if}
		{#if restoredVersion}
			<p role="status">{$t("fileHistory.restored", { n: restoredVersion })}</p>
		{/if}
		{#if selection && current}
			<h3 tabindex="-1" bind:this={comparisonHeading}>
				<button class="btn-ghost btn-sm" onclick={backToHistory}>
					<ChevronLeft size={16} aria-hidden="true" />
					{$t("artifacts.history.title")}
				</button>
			</h3>
			{#await comparison}
				<p role="status">{$t("fileHistory.loadingComparison")}</p>
			{:then diff}
				{@render renderComparison(selection, current, diff)}
				{#if diff}
					<p class="history-meta">
						{$t("fileHistory.compareSummary", {
							added: diff.summary.addedLines,
							removed: diff.summary.removedLines,
							changed: diff.summary.changedLines,
						})}
					</p>
				{/if}
			{:catch}
				{@render renderComparison(selection, current, null)}
			{/await}
			<p class="history-meta">{$t("fileHistory.restoreExplanation")}</p>
			<button class="btn-primary btn-sm" disabled={restoring} onclick={() => selection && restore(selection, current)}>
				{$t("fileHistory.restoreThis")}
			</button>
		{:else}
			<h3 tabindex="-1" bind:this={historyHeading}>{$t("artifacts.history.title")}</h3>
			<ol class="history-entries">
				{#each entries as version (version.id)}
					<li class="history-entry">
						<div class="history-title">
							<strong>{$t("artifacts.history.versionFine", { n: version.version })}</strong>
							{#if version === current}
								<span class="history-now">{$t("artifacts.history.now")}</span>
							{/if}
						</div>
						<p class="history-meta">
							{dateFormatter.format(version.createdAt)}
							{#if version.restoredFrom !== null}
								· {$t("fileHistory.restoredFrom", { n: version.restoredFrom })}
							{/if}
						</p>
						<div class="history-actions">
							{#if current && version !== current}
								<button class="btn-secondary btn-sm" disabled={restoring} onclick={() => showComparison(version, current)}>
									{$t("fileHistory.compare")}
								</button>
								<button class="btn-ghost btn-sm" disabled={restoring} onclick={() => restore(version, current)}>
									{$t("fileHistory.restore")}
								</button>
							{:else if onOpenVersion && version.id !== artifactId}
								<button class="btn-secondary btn-sm" onclick={() => onOpenVersion?.(version)}>
									{$t("fileHistory.openCurrent")}
								</button>
							{/if}
						</div>
					</li>
				{/each}
			</ol>
		{/if}
	{:catch}
		<p role="alert">{$t("fileHistory.loadFailed")}</p>
		<button class="btn-secondary btn-sm" onclick={() => (history = listFileHistory(artifactId))}>{$t("common.tryAgain")}</button>
	{/await}
</div>

<style>
	.file-history {
		overflow: auto;
		padding: 1rem;
	}
	h3, h4 {
		margin: 0 0 0.75rem;
		font-weight: 600;
	}
	.history-entries {
		display: grid;
		gap: 0.65rem;
		list-style: none;
		padding: 0;
	}
	.history-entry {
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		padding: 0.75rem;
	}
	.history-title, .history-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
	.history-meta {
		color: var(--text-secondary);
		font-size: 0.875rem;
		margin: 0.35rem 0 0.65rem;
	}
	.history-now {
		border-radius: var(--radius-full);
		background: var(--accent-fill);
		color: var(--on-accent);
		font-size: 0.75rem;
		padding: 0.125rem 0.5rem;
	}
	.comparison {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.5rem;
	}
	.comparison-column {
		min-width: 0;
	}
	.comparison-column pre {
		max-height: 55vh;
		overflow: auto;
		padding: 0.5rem;
		border: 1px solid var(--border-default);
	}
	.comparison-column pre > span {
		display: block;
	}
	.added {
		background: color-mix(in srgb, var(--success) 15%, transparent);
	}
	.removed {
		background: color-mix(in srgb, var(--danger) 15%, transparent);
	}
	.comparison-preview {
		display: flex;
		flex-direction: column;
		height: 55vh;
	}
</style>
