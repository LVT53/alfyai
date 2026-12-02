<script lang="ts">
import { ChevronRight, Download, Files } from "@lucide/svelte";
import FileTypeIcon from "$lib/components/ui/FileTypeIcon.svelte";
import { getCategory, type FileTypeCategory } from "$lib/shared/file-types";
import { prewarmDocumentPreview } from "$lib/client/document-preview-prewarm";
import { handleDownloadAnchorClick } from "$lib/client/downloads";
import { t } from "$lib/i18n";
import type {
	FileProductionJob,
	FileProductionJobFile,
} from "$lib/server/services/file-production/types";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import { formatByteSize } from "$lib/utils/format";
import {
	fileProductionErrorKey,
	FILE_PRODUCTION_STOP_CODES,
	formatElapsed,
	isPendingFileProductionJobId,
	isStaleJob,
} from "./file-production-helpers";

let {
	jobs,
	onOpenDocument = undefined,
	onRetry = undefined,
	onCancel = undefined,
	onDismiss = undefined,
}: {
	jobs: FileProductionJob[];
	onOpenDocument?: ((document: DocumentWorkspaceItem) => void) | undefined;
	onRetry?: ((jobId: string) => void) | undefined;
	onCancel?: ((jobId: string) => void) | undefined;
	onDismiss?: ((jobId: string) => void) | undefined;
} = $props();

const fileCount = $derived(
	jobs.reduce((count, item) => count + item.files.length, 0),
);
const totalBytes = $derived(
	jobs.reduce(
		(total, item) =>
			item.files.reduce((sum, file) => sum + file.sizeBytes, total),
		0,
	),
);
const hasActiveJob = $derived(
	jobs.some((item) => item.status === "queued" || item.status === "running"),
);

// The elapsed label and the stale state use real time; the progress is indeterminate.
let nowMs = $state(Date.now());
$effect(() => {
	if (!hasActiveJob) return;
	nowMs = Date.now();
	const interval = window.setInterval(() => {
		nowMs = Date.now();
	}, 1000);
	return () => window.clearInterval(interval);
});

function tileCategory(
	filename: string,
	mimeType: string | null,
): FileTypeCategory {
	const category = getCategory(filename, mimeType);
	switch (category) {
		case "image":
		case "spreadsheet":
		case "pdf":
		case "document":
		case "text":
			return category;
		default:
			return "other";
	}
}

function fileFacts(file: FileProductionJobFile): string {
	const dot = file.filename.lastIndexOf(".");
	const size = formatByteSize(file.sizeBytes, { trimWholeUnits: true });
	return dot > 0 && dot < file.filename.length - 1
		? `${file.filename.slice(dot + 1).toUpperCase()} · ${size}`
		: size;
}

function openFile(job: FileProductionJob, file: FileProductionJobFile) {
	if (!onOpenDocument || !file.previewUrl) return;
	onOpenDocument({
		id: file.id,
		source: "chat_generated_file",
		filename: file.filename,
		title: file.documentLabel ?? file.filename,
		documentFamilyId: file.documentFamilyId ?? null,
		documentFamilyStatus: file.documentFamilyStatus ?? null,
		documentLabel: file.documentLabel ?? null,
		documentRole: file.documentRole ?? null,
		versionNumber: file.versionNumber ?? 1,
		originConversationId: file.originConversationId ?? job.conversationId,
		originAssistantMessageId:
			file.originAssistantMessageId ?? job.assistantMessageId ?? null,
		sourceChatFileId: file.sourceChatFileId ?? file.id,
		mimeType: file.mimeType,
		previewUrl: file.previewUrl,
		artifactId: file.artifactId ?? null,
		conversationId: job.conversationId,
		downloadUrl: file.downloadUrl,
	});
}

function handlePreviewIntent(file: FileProductionJobFile) {
	void prewarmDocumentPreview(file);
}
</script>

{#snippet tile(filename: string, mimeType: string | null, tone: "accent" | "danger" | "ghost" = "accent")}
	<span
		class="tile"
		class:tile--sm={fileCount > 1}
		class:tile--accent={tone === 'accent'}
		class:tile--danger={tone === 'danger'}
		class:tile--ghost={tone === 'ghost'}
		data-kit
	>
		<FileTypeIcon category={tileCategory(filename, mimeType)} size={fileCount > 1 ? 16 : 18} />
	</span>
{/snippet}

{#snippet outputRow(item: FileProductionJob, file: FileProductionJobFile)}
	<div class="file-card-row" data-testid="file-production-output">
		<button
			type="button"
			class="file-open"
			disabled={!file.previewUrl || !onOpenDocument}
			onclick={() => openFile(item, file)}
			onpointerenter={() => handlePreviewIntent(file)}
			onfocus={() => handlePreviewIntent(file)}
			aria-label={$t('fileProduction.openLabel', { filename: file.filename })}
		>
			{@render outputIdentity(file)}
			<span class="file-open-label">
				{$t('fileProduction.open')} <ChevronRight size={14} aria-hidden="true" />
			</span>
		</button>
		<a
			class="btn-icon-bare file-download"
			href={file.downloadUrl}
			download={file.filename}
			onclick={(event) => handleDownloadAnchorClick(event, file.downloadUrl, file.filename)}
			aria-label={$t('fileProduction.downloadLabel', { filename: file.filename })}
			title={$t('fileProduction.downloadLabel', { filename: file.filename })}
		>
			<Download size={18} aria-hidden="true" />
		</a>
	</div>
{/snippet}

{#snippet outputIdentity(file: FileProductionJobFile)}
	{@render tile(file.filename, file.mimeType)}
	<span class="file-card-text">
		<span class="file-name" title={file.filename}>{file.filename}</span>
		<span class="file-meta">{fileFacts(file)}</span>
	</span>
{/snippet}

{#if jobs.length > 0}
	<div
		class="card card--flush file-card"
		class:file-card--deleted={jobs.length === 1 && Boolean(jobs[0]?.filesDeleted)}
		data-kit
		data-testid="file-production-card"
	>
		{#if fileCount > 1}
			<div class="file-card-row">
				<span class="tile tile--accent" data-kit><Files size={18} aria-hidden="true" /></span>
				<span class="file-card-text">
					<strong>{$t('fileProduction.fileCount', { count: fileCount })}</strong>
					{#if totalBytes > 0}
						<span class="file-meta">{formatByteSize(totalBytes, { trimWholeUnits: true })}</span>
					{/if}
				</span>
			</div>
		{/if}
		{#each jobs as item (item.id)}
			{@const active = item.status === 'queued' || item.status === 'running'}
			{@const stopped = item.status === 'cancelled'}
			{@const failed = item.status === 'failed'}
			{@const canRetry = failed && item.error?.retryable === true}
			{@const quiet = stopped || FILE_PRODUCTION_STOP_CODES.has(item.error?.code ?? '')}
			{@const pending = isPendingFileProductionJobId(item.id)}
			{@const stale = active && isStaleJob(item.createdAt, nowMs)}
			{@const progressLabel = $t(item.status === 'queued' ? 'fileProduction.queuedDescription' : 'fileProduction.runningDescription')}
			{#if item.filesDeleted}
				<div class="file-output-group" data-testid="file-production-files">
					<div class="file-card-row" data-testid="file-row-deleted">
						<div class="file-identity">
							{@render tile(item.title, null, 'ghost')}
							<span class="file-card-text">
								<span class="file-name" title={item.title}>{item.title}</span>
								<span class="file-meta">{$t('artifacts.deleted.file')}</span>
								{#if !item.filesDeleted.canRegenerate}
									<span class="file-meta">{$t('artifacts.deleted.unavailable')}</span>
								{/if}
							</span>
						</div>
						{#if item.filesDeleted.canRegenerate && onRetry && !pending}
							<button type="button" class="btn-secondary btn-sm" onclick={() => onRetry?.(item.id)}
								aria-label={$t('artifacts.deleted.regenerateA11y', { title: item.title })}>
								{$t('artifacts.deleted.regenerate')}
							</button>
						{/if}
					</div>
				</div>
			{:else}
				{#if active || failed || stopped}
					<div
						class="file-job-state"
						data-state={item.status}
						aria-busy={active}
						data-motion={active && !stale ? 'producing-sweep' : undefined}
					>
						<div class="file-card-row">
							<div class="file-identity">
								{@render tile(item.title, null, quiet ? 'ghost' : failed ? 'danger' : 'accent')}
								<span class="file-card-text">
									<span class="file-name" title={item.title}>{item.title}</span>
									{#if stale}
										<span class="file-meta stale">
											<strong>{$t('fileProduction.staleHeading')}</strong>
											{$t('fileProduction.staleDescription')}
										</span>
									{:else if active}
										<span class="file-meta">
											<span>{progressLabel}</span>
											<span aria-hidden="true"> · </span>
											<span class="job-elapsed" data-testid="file-production-elapsed">{formatElapsed(item.createdAt, nowMs)}</span>
										</span>
									{/if}
								</span>
							</div>
							{#if active && onCancel && !pending}
								<button type="button" class="btn-secondary btn-sm" onclick={() => onCancel?.(item.id)}
									aria-label={$t('fileProduction.stopLabel')}>
									{$t('fileProduction.stop')}
								</button>
							{:else if canRetry && onRetry && !pending}
								<button type="button" class="btn-secondary btn-sm" onclick={() => onRetry?.(item.id)}>
									{$t('common.tryAgain')}
								</button>
							{:else if (failed || stopped) && !canRetry && onDismiss && !pending}
								<button type="button" class="btn-secondary btn-sm" onclick={() => onDismiss?.(item.id)}
									aria-label={$t('fileProduction.dismissLabel')}>
									{$t('fileProduction.dismiss')}
								</button>
							{/if}
						</div>
						<div class="file-job-detail">
							{#if active}
								<div
									class="progress progress--sm"
									class:progress--indeterminate={!stale}
									class:progress--warning={stale}
									data-kit
									role="progressbar"
									aria-label={progressLabel}
									style:--value={stale ? '100%' : undefined}
								>
									<div class="progress-bar"></div>
								</div>
							{:else}
								<p class="job-reason" role={quiet ? undefined : 'alert'}>
									{$t(stopped ? 'fileProduction.cancelledDescription' : fileProductionErrorKey(item.error?.code))}
								</p>
								{#if !canRetry}
									<p class="file-meta">{$t('fileProduction.suggestion')}</p>
								{/if}
							{/if}
						</div>
					</div>
				{/if}
				{#if item.files.length > 0}
					<div class="file-output-group" data-testid="file-production-files">
						{#each item.files as file (file.id)}
							{@render outputRow(item, file)}
						{/each}
					</div>
				{/if}
			{/if}
		{/each}
	</div>
{/if}

<style>
	.file-card.card--flush {
		container-type: inline-size;
		width: 100%;
		min-width: 0;
		border-color: color-mix(in srgb, var(--text-primary) 7%, transparent);
		border-radius: calc(var(--radius-control) + 2px);
		background-color: color-mix(in srgb, var(--text-primary) 4%, var(--surface-page));
	}
	.file-card.card--flush.file-card--deleted {
		border-style: dashed;
		background-color: transparent;
	}
	.file-card--deleted .file-name {
		color: var(--text-muted);
		font-weight: 400;
	}
	.file-card-row {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
		padding: 8px 10px;
	}
	.file-card > :is(.file-output-group, .file-job-state, .file-card-row) + :is(.file-output-group, .file-job-state, .file-card-row),
	.file-output-group > .file-card-row + .file-card-row {
		border-top: 1px solid var(--border-default);
	}
	.file-open,
	.file-identity {
		display: flex;
		flex: 1;
		align-items: center;
		gap: 10px;
		min-width: 0;
	}
	.file-open {
		min-height: 36px;
		border: 0;
		border-radius: var(--radius-md);
		padding: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	.file-open:hover:not(:disabled) {
		background: var(--surface-hover);
	}
	.file-open:disabled {
		cursor: default;
	}
	.file-open:disabled .file-open-label {
		color: var(--text-muted);
	}
	.file-open:focus-visible {
		outline: 2px solid var(--focus-ring);
		outline-offset: 2px;
	}
	.file-card-text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.file-name {
		display: -webkit-box;
		overflow: hidden;
		color: var(--text-primary);
		font-weight: 600;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.file-meta {
		color: var(--text-muted);
		font-size: var(--text-xs);
		overflow-wrap: anywhere;
	}
	.file-open-label,
	.file-download {
		flex: none;
	}
	.file-open-label {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		color: var(--accent-text);
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.file-download {
		text-decoration: none;
	}
	.file-job-detail {
		display: grid;
		gap: 4px;
		padding: 0 12px 10px;
	}
	.file-job-detail p {
		margin: 0;
	}
	.job-reason {
		color: var(--text-primary);
	}
	.stale {
		color: var(--warning);
	}
	.job-elapsed {
		font-variant-numeric: tabular-nums;
	}
	@container (max-width: 220px) {
		.file-open {
			display: grid;
			grid-template-columns: auto minmax(0, 1fr);
			gap: 2px 6px;
		}
		.file-open-label {
			grid-column: 1 / -1;
			justify-self: start;
		}
		.file-download {
			align-self: flex-end;
		}
		.file-card-row:has(.file-identity) {
			flex-wrap: wrap;
		}
		.file-card-row .file-identity {
			flex-basis: 100%;
		}
	}
	@media (max-width: 639px), (pointer: coarse) {
		.file-open, .file-download {
			min-height: 44px;
			min-width: 44px;
		}
	}
</style>
