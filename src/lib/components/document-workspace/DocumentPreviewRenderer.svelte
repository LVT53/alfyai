<script lang="ts">
import UploadPictureMarks from "$lib/components/artifacts/image/UploadPictureMarks.svelte";
import ReportReadAloud from "$lib/components/read-aloud/ReportReadAloud.svelte";
import type { ReportReadingSource } from "$lib/client/read-aloud/controller";
import { frameLoadTripwire } from "$lib/utils/frame-load-tripwire";
import { reportFrameAddress } from "$lib/shared/read-aloud/report-frame-address";
import {
	type ReportAddress,
	reportAddressOf,
} from "$lib/shared/read-aloud/report-address";
import type { ImageMark } from "$lib/shared/artifacts/image-body";
import { isGenericMimeType } from "$lib/shared/file-types";
import { ensureFilenameExtension } from "$lib/shared/file-types/download-name";
import { browser } from "$app/environment";
import { t } from "$lib/i18n";
import { sanitizeHtml } from "$lib/utils/html-sanitizer";
import type { PreviewFileType } from "$lib/utils/file-preview";
import { tick } from "svelte";
import DocumentPreviewToolbar from "./DocumentPreviewToolbar.svelte";
import { FileWarning } from "@lucide/svelte";
import { previewZoomGestures } from "./preview-runtime/preview-zoom-gestures";
import { readReportZoom } from "./preview-runtime/report-zoom";
import PreviewLoading from "./PreviewLoading.svelte";
import {
	isOfficePreviewAdapter,
	isOfficePreviewKind,
	loadImagePreviewComponent,
	loadPdfPreviewComponent,
	loadPreviewRuntime,
	renderPreviewOfficeAdapter,
	renderPreviewTextAdapter,
	resolvePreviewSourceUrl,
	type ImagePreviewComponent as ImagePreviewComponentType,
	type OfficePreviewReady,
	type PdfPreviewComponent as PdfPreviewComponentType,
	type PreviewRuntimeAdapter,
} from "./preview-runtime";
import { htmlPreviewSandbox } from "./preview-runtime/html-sandbox";
import type { TextPreviewRenderResult } from "./preview-runtime/text";

let {
	open,
	artifactId,
	previewUrl = null,
	downloadUrl = null,
	filename,
	mimeType,
	currentPage = $bindable(1),
	totalPages = $bindable(0),
	marks = [],
	onMarksChange,
	onMarksContinue,
	readAloudReport = null,
}: {
	open: boolean;
	artifactId: string | null;
	previewUrl?: string | null;
	downloadUrl?: string | null;
	filename: string;
	mimeType: string | null;
	currentPage?: number;
	totalPages?: number;
	/** The boxes on this photo; with `onMarksChange` an image gets the Mark tool. */
	marks?: ImageMark[];
	onMarksChange?: ((marks: ImageMark[]) => void) | undefined;
	onMarksContinue?: (() => void) | undefined;
	/**
	 * Read aloud on a standard report (`ReportReadAloud.svelte`): where the panel
	 * takes the reading source from, with the report named by the address the
	 * preview showed it by (`reportAddressOf`: a chat file, or a library item). The
	 * report's own response carries read aloud's bridge (the server adds it); this
	 * only mounts the page's half over the frame.
	 */
	readAloudReport?: {
		onSource: (
			reading: { report: ReportAddress; source: ReportReadingSource } | null,
		) => void;
	} | null;
} = $props();

let content = $state<Blob | null>(null);
let adapter = $state<PreviewRuntimeAdapter | null>(null);
let textPreview = $state<TextPreviewRenderResult | null>(null);
let officePreview = $state<OfficePreviewReady | null>(null);
let isLoading = $state(false);
let error = $state<string | null>(null);
let fileType = $state<PreviewFileType>("unsupported");
let previewZoom = $state(1);
const previewZoomControls = {
	getZoom: () => previewZoom,
	setZoom: (scale: number) => {
		previewZoom = Math.min(3, Math.max(0.5, scale));
	},
};

function setZoomBy(delta: number) {
	previewZoomControls.setZoom(previewZoom + delta);
}

function handleReportZoom(event: MessageEvent) {
	if (!htmlFrame || reportFrameTripped || !trustedReport) return;
	const gesture = readReportZoom(event, htmlFrame);
	if (!gesture) return;
	if (gesture.type === "wheel") setZoomBy(gesture.direction * 0.12);
	else previewZoomControls.setZoom(previewZoom * gesture.ratio);
}

let officePreviewRef = $state<HTMLDivElement | null>(null);
let missingPreviewSource = $derived(
	!resolvePreviewSourceUrl({ artifactId, previewUrl }),
);
let PdfPreviewComponent = $state<PdfPreviewComponentType | null>(null);
let ImagePreviewComponent = $state<ImagePreviewComponentType | null>(null);
let previewLoadToken = 0;
let htmlFrame = $state<HTMLIFrameElement | null>(null);
/**
 * A standard report, from the one load that found it trusted to run its scripts:
 * the address it was loaded from, which is what the frame shows (never the live
 * props, which can already name another file before the next load resets this:
 * security review M2), and its HTML as that address answered, the page's own copy
 * read aloud reads (never the frame).
 */
let trustedReport = $state<{ url: string; html: string } | null>(null);
/** The report navigated itself (`frameLoadTripwire`): its frame is gone until Reload. */
let reportFrameTripped = $state(false);

let canZoomPreview = $derived(
	!isLoading &&
		!error &&
		!missingPreviewSource &&
		content?.size !== 0 &&
		((fileType === "text" && Boolean(textPreview)) ||
			(fileType === "html" && Boolean(textPreview) && !reportFrameTripped) ||
			(isOfficePreviewKind(fileType) && Boolean(officePreview))),
);
/** Bumped by Reload: a new frame element, with its own first load. */
let reportFrameGeneration = $state(0);
let previewSource = $derived(
	resolvePreviewSourceUrl({ artifactId, previewUrl }),
);
/** The report this preview shows, for read aloud: by its chat file or its library item. */
let reportAddress = $derived(reportAddressOf(trustedReport?.url ?? null));

$effect(() => {
	const previewSourceUrl = resolvePreviewSourceUrl({ artifactId, previewUrl });
	if (open && previewSourceUrl) {
		startPreviewLoad();
		return () => {
			invalidatePreviewLoad();
		};
	}

	invalidatePreviewLoad();
	resetPreviewState();
	isLoading = false;
});

$effect(() => {
	if (
		fileType !== "pptx" ||
		!officePreview ||
		!officePreviewRef ||
		currentPage < 1 ||
		totalPages <= 0
	) {
		return;
	}

	const targetPage = Math.max(1, Math.min(currentPage, totalPages));
	void tick().then(() => {
		if (
			fileType !== "pptx" ||
			!officePreviewRef ||
			currentPage !== targetPage
		) {
			return;
		}
		const slide =
			officePreviewRef.querySelectorAll<HTMLElement>(".pptx-slide")[
				targetPage - 1
			];
		slide?.scrollIntoView?.({ behavior: "smooth", block: "start" });
	});
});

function resetPreviewState() {
	previewZoom = 1;
	content = null;
	adapter = null;
	textPreview = null;
	trustedReport = null;
	reportFrameTripped = false;
	officePreview = null;
	error = null;
	fileType = "unsupported";
	PdfPreviewComponent = null;
	ImagePreviewComponent = null;
	currentPage = 1;
	totalPages = 0;
}

function invalidatePreviewLoad() {
	previewLoadToken += 1;
}

function startPreviewLoad() {
	if (missingPreviewSource) return;
	const loadToken = ++previewLoadToken;
	void fetchFile(loadToken);
}

function isStalePreviewLoad(loadToken: number): boolean {
	return loadToken !== previewLoadToken;
}

async function fetchFile(loadToken: number) {
	isLoading = true;
	resetPreviewState();

	try {
		const result = await loadPreviewRuntime({
			artifactId,
			previewUrl,
			filename,
			mimeType,
		});

		if (isStalePreviewLoad(loadToken)) return;

		if (result.status === "error") {
			throw new Error(result.error);
		}

		content = result.blob;
		adapter = result.adapter;
		fileType = result.fileType;

		if (result.adapter.kind === "text" || result.adapter.kind === "html") {
			const renderedText = await renderPreviewTextAdapter(result.adapter, {
				isDark: isDarkTheme(),
			});
			if (isStalePreviewLoad(loadToken)) return;
			textPreview = renderedText;
			// A standard report is framed by the address it was loaded from (below); the
			// page keeps what that address answered with.
			trustedReport =
				result.adapter.kind === "html" && result.adapter.trustedRuntime
					? { url: result.sourceUrl, html: result.adapter.text }
					: null;
			return;
		}

		if (result.adapter.kind === "pdf") {
			const PdfComponent = await loadPdfPreviewComponent();
			if (isStalePreviewLoad(loadToken)) return;
			PdfPreviewComponent = PdfComponent;
			return;
		}

		if (result.adapter.kind === "image") {
			const ImageComponent = await loadImagePreviewComponent();
			if (isStalePreviewLoad(loadToken)) return;
			ImagePreviewComponent = ImageComponent;
			return;
		}

		if (isOfficePreviewAdapter(result.adapter)) {
			const renderedOffice = await renderPreviewOfficeAdapter(result.adapter);
			if (isStalePreviewLoad(loadToken)) return;
			if (renderedOffice.status === "error") {
				throw new Error(renderedOffice.error);
			}
			officePreview = renderedOffice;
			if (renderedOffice.kind === "pptx") {
				totalPages = renderedOffice.totalPages ?? 0;
				currentPage = renderedOffice.currentPage ?? 1;
			}
		}
	} catch (err) {
		if (isStalePreviewLoad(loadToken)) return;
		error = err instanceof Error ? err.message : "Failed to load file";
	} finally {
		if (!isStalePreviewLoad(loadToken)) {
			isLoading = false;
		}
	}
}

function tripReportFrame(): void {
	reportFrameTripped = true;
}

function reloadReportFrame(): void {
	reportFrameGeneration += 1;
	reportFrameTripped = false;
}

function isDarkTheme(): boolean {
	return browser
		? (document?.documentElement?.classList.contains("dark") ?? false)
		: false;
}

function reportAdapterError(message: string) {
	error = message;
}

function downloadFile() {
	if (!content) return;
	const url = URL.createObjectURL(content);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = ensureFilenameExtension(
		filename,
		isGenericMimeType(content.type) ? mimeType : content.type,
	);
	document.body.appendChild(anchor);
	anchor.click();
	document.body.removeChild(anchor);
	URL.revokeObjectURL(url);
}
</script>

<svelte:window onmessage={handleReportZoom} />

{#if open}
	{#snippet PreviewPanel()}
		<div
			role="region"
			aria-label={filename}
			class:preview-panel={true}
			class:preview-panel-embedded={true}
			use:previewZoomGestures={{
				getZoom: previewZoomControls.getZoom,
				setZoom: previewZoomControls.setZoom,
				enabled: () => canZoomPreview,
			}}
		>
			<div
				class:preview-body={true}
				class:preview-body-embedded={true}
				class:preview-body-html={fileType === "html"}
				class:preview-body-zoomable={canZoomPreview}
				class:preview-body-visual={fileType === "pdf" || fileType === "image"}
				style={fileType === "html"
					? "overflow-x: hidden; overflow-y: hidden;"
					: undefined}
			>
				{#if isLoading}
					<PreviewLoading />
				{:else if error || missingPreviewSource || fileType === "unsupported" || content?.size === 0 || (isOfficePreviewKind(fileType) && !officePreview)}
					<div class="preview-failure" role="status">
						<FileWarning size={24} aria-hidden="true" />
						<p>{$t("filePreview.couldntOpen")}</p>
						<div class="preview-failure-actions">
							<button type="button" class="btn-secondary" onclick={startPreviewLoad}
								disabled={missingPreviewSource}>
								{$t("filePreview.retry")}
							</button>
							{#if downloadUrl}
								<a class="btn-secondary" href={downloadUrl} download={filename}>
									{$t("filePreview.downloadInstead")}
								</a>
							{:else}
								<button type="button" class="btn-secondary" onclick={downloadFile} disabled={!content}>
									{$t("filePreview.downloadInstead")}
								</button>
							{/if}
						</div>
					</div>
				{:else if fileType === "pdf"}
					{#if content && adapter?.kind === "pdf" && PdfPreviewComponent}
						<PdfPreviewComponent
							blob={content}
							{filename}
							bind:currentPage
							bind:totalPages
							onError={reportAdapterError}
						/>
					{/if}
				{:else if fileType === "image"}
					{#if content && adapter?.kind === "image" && ImagePreviewComponent}
						{#if onMarksChange && previewSource}
							<UploadPictureMarks
								url={previewSource}
								{filename}
								{marks}
								onChange={onMarksChange}
								onContinue={onMarksContinue}
							>
								{#snippet preview()}
									{#if content && ImagePreviewComponent}
										<ImagePreviewComponent blob={content} {filename} onError={reportAdapterError} />
									{/if}
								{/snippet}
							</UploadPictureMarks>
						{:else}
							<ImagePreviewComponent blob={content} {filename} onError={reportAdapterError} />
						{/if}
					{/if}
				{:else if fileType === "text"}
					{#if textPreview}
						<div class="p-6" style:zoom={previewZoom}>
							{#if textPreview.kind === "csv"}
								<div class="csv-table-container">
									{@html sanitizeHtml(textPreview.html)}
								</div>
							{:else if textPreview.kind === "markdown"}
								<div class="markdown-document-preview">
									{@html textPreview.html}
								</div>
							{:else if textPreview.kind === "highlighted"}
								<div class="file-text-preview">
									{@html textPreview.html}
								</div>
							{/if}
						</div>
					{/if}
				{:else if fileType === "html"}
					{#if textPreview?.kind === "html"}
						<div
							class="html-preview-shell"
							style:--html-preview-zoom={previewZoom}
							style="height: 100%; padding: 0; background: rgba(0, 0, 0, 0);"
						>
								<div class="html-preview-zoom">
								{#if textPreview.trustedRuntime}
									<!-- A standard report, framed by its own preview address: it runs under the
									     policy its response carries, never the page's, in an opaque origin.
									     A load the page did not ask for means it navigated itself: the frame
									     goes, and Reload frames it again as a new element. -->
									{#if reportFrameTripped}
										<div class="html-preview-tripwire" role="alert">
											<p>{$t('documentWorkspace.reportFrame.tripwire')}</p>
											<button type="button" class="btn-secondary" onclick={reloadReportFrame}>
												{$t('documentWorkspace.reportFrame.reload')}
											</button>
										</div>
									{:else if trustedReport}
										{@const frameAddress = reportFrameAddress(trustedReport.url)}
										{#key `${frameAddress}#${reportFrameGeneration}`}
											<iframe
												bind:this={htmlFrame}
												use:frameLoadTripwire={tripReportFrame}
												class="html-preview-frame"
												title={$t('documentWorkspace.htmlPreviewLabel', { filename })}
												sandbox={htmlPreviewSandbox(true)}
												style="height: 100%; flex-grow: 1; border: 0; border-radius: 0; background: rgba(0, 0, 0, 0);"
												src={frameAddress}
											></iframe>
										{/key}
										{#if readAloudReport && reportAddress && htmlFrame}
											<ReportReadAloud
												frame={htmlFrame}
												html={trustedReport.html}
												report={reportAddress}
												onSource={readAloudReport.onSource}
											/>
										{/if}
									{/if}
								{:else}
									<iframe
										class="html-preview-frame"
										title={$t('documentWorkspace.htmlPreviewLabel', { filename })}
										sandbox={htmlPreviewSandbox(false)}
										style="height: 100%; flex-grow: 1; border: 0; border-radius: 0; background: rgba(0, 0, 0, 0);"
										srcdoc={textPreview.srcdoc}
									></iframe>
								{/if}
							</div>
						</div>
					{/if}
				{:else if isOfficePreviewKind(fileType)}
					{#if officePreview}

						<div class="p-6 docx-preview" style:zoom={previewZoom} bind:this={officePreviewRef}>
							{@html sanitizeHtml(officePreview.html)}
						</div>
					{/if}
				{/if}
			</div>
			{#if canZoomPreview}
				<DocumentPreviewToolbar
					pageKind={officePreview?.kind === "pptx" ? "slide" : null}
					bind:currentPage
					{totalPages}
					zoom={previewZoom}
					onZoomIn={() => setZoomBy(0.25)}
					onZoomOut={() => setZoomBy(-0.25)}
					onResetZoom={() => previewZoomControls.setZoom(1)}
				/>
			{/if}
		</div>
	{/snippet}

	<div class="preview-embedded-shell">
		{@render PreviewPanel()}
	</div>
{/if}

<style>
	.preview-failure {
		display: grid;
		justify-items: center;
		gap: 0.75rem;
		padding: 2rem 1rem;
		text-align: center;
		color: var(--text-secondary);
	}

	.preview-failure-actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.5rem;
	}

	@media (any-pointer: coarse) {
		.preview-failure-actions :is(a, button) {
			min-height: 44px;
		}
	}

	:global(.docx-preview) {
		font-family: var(--font-sans);
		line-height: 1.6;
		color: var(--text-primary);
	}

	:global(.docx-preview h1),
	:global(.docx-preview h2),
	:global(.docx-preview h3),
	:global(.docx-preview h4) {
		font-family: 'Nimbus Sans L', sans-serif;
		margin-top: 1.5em;
		margin-bottom: 0.5em;
	}

	:global(.docx-preview p) {
		margin-bottom: 1em;
	}

	:global(.docx-preview ul) {
		margin: 1em 0;
		padding-left: 1.25rem;
		list-style: disc;
	}

	:global(.docx-preview table) {
		width: 100%;
		border-collapse: collapse;
		margin: 1em 0;
	}

	:global(.docx-preview td),
	:global(.docx-preview th) {
		border: 1px solid var(--border-default);
		padding: 0.5em;
		text-align: left;
	}

	:global(.xlsx-container) {
		font-family: 'Nimbus Sans L', sans-serif;
	}

	:global(.xlsx-container .sheet) {
		margin-bottom: 2em;
	}

	:global(.xlsx-container .sheet h4) {
		font-size: 0.875rem;
		font-weight: 600;
		color: var(--text-muted);
		margin-bottom: 0.5em;

		letter-spacing: 0.05em;
	}

	:global(.xlsx-table) {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.875rem;
	}

	:global(.xlsx-table td),
	:global(.xlsx-table th) {
		border: 1px solid var(--border-default);
		padding: 0.5rem 0.75rem;
		text-align: left;
	}

	:global(.xlsx-table tr:first-child td) {
		background: var(--surface-overlay);
		font-weight: 600;
	}

	:global(.xlsx-table tr:nth-child(even)) {
		background: color-mix(in srgb, var(--surface-page) 50%, transparent);
	}

	:global(.pptx-container) {
		font-family: 'Nimbus Sans L', sans-serif;
		min-width: 0;
		max-width: 58rem;
		margin: 0 auto;
	}

	:global(.pptx-slide) {
		background: transparent;
		min-width: 0;
		scroll-margin-top: var(--preview-toolbar-jump-offset);
	}

	:global(.pptx-slide-frame) {
		position: relative;
		overflow: hidden;
		border: 1px solid var(--border-default);
		border-radius: 0.55rem;
		background: var(--media-foreground);
		box-shadow: 0 0.75rem 1.8rem rgba(0, 0, 0, 0.08);
	}

	:global(.pptx-slide-badge) {
		position: absolute;
		right: 0.55rem;
		bottom: 0.55rem;
		border: 1px solid color-mix(in srgb, var(--media-foreground) 72%, var(--rendered-slide-label-border) 28%);
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.88);
		padding: 0.18rem 0.5rem;
		font-size: 0.75rem;
		font-weight: 700;
		line-height: 1.2;
		color: var(--rendered-slide-label-text);
		backdrop-filter: blur(6px);
	}

	:global(.pptx-slide-separator) {
		position: relative;
		height: 1.05rem;
		margin: 0.22rem 0;
	}

	:global(.pptx-slide-separator::before),
	:global(.pptx-slide-separator::after) {
		content: "";
		position: absolute;
		left: 50%;
		transform: translateX(-50%);
	}

	:global(.pptx-slide-separator::before) {
		top: 0;
		bottom: 0;
		width: 1px;
		background: linear-gradient(
			180deg,
			transparent,
			color-mix(in srgb, var(--border-default) 76%, var(--text-primary) 24%),
			transparent
		);
	}

	:global(.pptx-slide-separator::after) {
		top: 50%;
		width: 0.38rem;
		height: 0.38rem;
		border: 1px solid var(--border-default);
		border-radius: 999px;
		background: var(--surface-page);
		transform: translate(-50%, -50%);
	}

	:global(.pptx-slide-image) {
		display: block;
		width: 100%;
		height: auto;
		background: var(--media-foreground);
	}

	:global(.file-text-preview .shiki),
	:global(.file-text-preview pre) {
		margin: 0;
		border: 1px solid var(--border-default);
		border-radius: 1rem;
		padding: 1rem;
		overflow-x: hidden;
		font-size: 0.875rem;
		line-height: 1.6;
		white-space: pre-wrap;
		overflow-wrap: break-word;
		word-break: break-word;
	}

	:global(.file-text-preview code) {
		font-family: var(--font-mono, 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace);
		white-space: pre-wrap;
		overflow-wrap: break-word;
		word-break: break-word;
	}

	:global(.csv-table-container) {
		font-family: 'Nimbus Sans L', sans-serif;
		overflow-x: auto;
	}

	:global(.csv-table) {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.875rem;
	}

	:global(.csv-table td),
	:global(.csv-table th) {
		border: 1px solid var(--border-default);
		padding: 0.5rem 0.75rem;
		text-align: left;
	}

	:global(.csv-table tr:first-child td) {
		background: var(--surface-overlay);
		font-weight: 600;
	}

	:global(.csv-table tr:nth-child(even)) {
		background: color-mix(in srgb, var(--surface-page) 50%, transparent);
	}

	:global(.markdown-document-preview) {
		/* `ch` is the width of this face's zero: 81ch of Nimbus is the line 72ch of the serif was. */
		max-width: 81ch;
		margin: 0 auto;
		font-family: var(--font-sans);
		font-size: 0.96rem;
		line-height: 1.72;
		color: var(--text-primary);
	}

	:global(.markdown-document-preview h1),
	:global(.markdown-document-preview h2),
	:global(.markdown-document-preview h3),
	:global(.markdown-document-preview h4),
	:global(.markdown-document-preview h5),
	:global(.markdown-document-preview h6) {
		font-family: 'Nimbus Sans L', sans-serif;
		font-weight: 700;
		line-height: 1.25;
		color: var(--text-primary);
	}

	:global(.markdown-document-preview h1) {
		margin: 0 0 1.1rem;
		font-size: 1.75rem;
	}

	:global(.markdown-document-preview h2) {
		margin: 2rem 0 0.8rem;
		padding-bottom: 0.35rem;
		border-bottom: 1px solid var(--border-subtle);
		font-size: 1.28rem;
	}

	:global(.markdown-document-preview h3) {
		margin: 1.55rem 0 0.6rem;
		font-size: 1.08rem;
	}

	:global(.markdown-document-preview h4),
	:global(.markdown-document-preview h5),
	:global(.markdown-document-preview h6) {
		margin: 1.25rem 0 0.5rem;
		font-size: 0.95rem;
	}

	:global(.markdown-document-preview p) {
		margin: 0 0 1rem;
	}

	:global(.markdown-document-preview ul),
	:global(.markdown-document-preview ol) {
		margin: 0.7rem 0 1rem;
		padding-left: 1.45rem;
	}

	:global(.markdown-document-preview ul) {
		list-style: disc;
	}

	:global(.markdown-document-preview ol) {
		list-style: decimal;
	}

	:global(.markdown-document-preview li) {
		margin: 0.28rem 0;
		padding-left: 0.2rem;
	}

	:global(.markdown-document-preview li > input[type='checkbox']) {
		margin-right: 0.45rem;
		transform: translateY(0.08rem);
	}

	:global(.markdown-document-preview blockquote) {
		margin: 1.1rem 0;
		padding: 0.05rem 0 0.05rem 1rem;
		border-left: 3px solid var(--border-strong);
		color: var(--text-secondary);
	}

	:global(.markdown-document-preview a) {
		color: var(--accent);
		text-decoration: underline;
		text-underline-offset: 0.18em;
	}

	:global(.markdown-document-preview code) {
		font-family: var(--font-mono, 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace);
		font-size: 0.9em;
	}

	:global(.markdown-document-preview :not(pre) > code) {
		border: 1px solid var(--border-subtle);
		border-radius: 0.28rem;
		padding: 0.08rem 0.28rem;
		background: color-mix(in srgb, var(--surface-elevated) 70%, var(--surface-page) 30%);
	}

	:global(.markdown-document-preview pre) {
		margin: 1rem 0;
		border: 1px solid var(--border-default);
		border-radius: 0.5rem;
		padding: 0.85rem 1rem;
		overflow-x: auto;
		font-size: 0.84rem;
		line-height: 1.55;
	}

	:global(.markdown-table-wrap) {
		margin: 1rem 0 1.25rem;
		overflow-x: auto;
	}

	:global(.markdown-table) {
		width: 100%;
		border-collapse: collapse;
		font-family: 'Nimbus Sans L', sans-serif;
		font-size: 0.86rem;
	}

	:global(.markdown-table th),
	:global(.markdown-table td) {
		border: 1px solid var(--border-default);
		padding: 0.5rem 0.68rem;
		text-align: left;
		vertical-align: top;
	}

	:global(.markdown-table th) {
		background: var(--surface-elevated);
		font-weight: 700;
	}

	:global(.markdown-frontmatter),
	:global(.markdown-callout) {
		margin: 0 0 1.15rem;
		border: 1px solid var(--border-default);
		border-radius: 0.55rem;
		background: color-mix(in srgb, var(--surface-elevated) 58%, var(--surface-page) 42%);
		font-family: 'Nimbus Sans L', sans-serif;
	}

	:global(.markdown-frontmatter) {
		padding: 0.65rem 0.75rem;
	}

	:global(.markdown-frontmatter dl) {
		display: grid;
		gap: 0.34rem;
		margin: 0;
	}

	:global(.markdown-frontmatter-row) {
		display: grid;
		grid-template-columns: minmax(6rem, 0.32fr) minmax(0, 1fr);
		gap: 0.75rem;
	}

	:global(.markdown-frontmatter dt),
	:global(.markdown-frontmatter dd) {
		margin: 0;
		font-size: 0.78rem;
	}

	:global(.markdown-frontmatter dt) {
		font-weight: 700;
		color: var(--text-muted);
	}

	:global(.markdown-callout) {
		padding: 0.8rem 0.9rem;
		border-left: 3px solid var(--border-strong);
	}

	:global(.markdown-callout-title) {
		margin-bottom: 0.4rem;
		font-size: 0.78rem;
		font-weight: 700;

		letter-spacing: 0.05em;
		color: var(--text-secondary);
	}

	:global(.markdown-callout-body > :last-child) {
		margin-bottom: 0;
	}

	.html-preview-shell {
		/* Read aloud's Read from here over a report is placed in it (`ReportReadAloud.svelte`). */
		position: relative;
		display: flex;
		min-height: 0;
		height: 100%;
		flex: 1 1 auto;
		padding: 0;
		background: transparent;
	}

	.html-preview-zoom {
		position: relative;
		display: flex;
		flex: none;
		width: calc(100% / var(--html-preview-zoom));
		height: calc(100% / var(--html-preview-zoom));
		transform: scale(var(--html-preview-zoom));
		transform-origin: left top;
	}

	.html-preview-tripwire {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--space-md);
		flex: 1 1 auto;
		padding: var(--space-lg);
		text-align: center;
		color: var(--text-secondary);
		font-size: 0.9rem;
	}

	.html-preview-frame {
		flex: 1 1 auto;
		min-height: 0;
		height: 100%;
		width: 100%;
		border: 0;
		border-radius: 0;
		background: transparent;
	}

	.preview-embedded-shell {
		display: flex;
		flex-direction: column;
		flex: 1 1 auto;
		min-height: 0;
		min-width: 0;
		background: var(--surface-page);
	}

	.preview-panel {
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
		background: var(--surface-elevated);
	}

	.preview-panel-embedded {
		flex: 1 1 auto;
		border: none;
		background: var(--surface-page);
		min-height: 0;
	}

	.preview-body {
		--preview-toolbar-jump-offset: 4rem;
		min-height: 0;
		min-width: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
	}

	.preview-body-embedded {
		flex: 1 1 auto;
		overflow-y: auto;
		touch-action: pan-y;
	}

	.preview-body-zoomable {
		padding-bottom: 4.25rem;
		touch-action: pan-x pan-y;
	}

	.preview-body-visual {
		display: flex;
		flex-direction: column;
		overflow: hidden;
	}

	.preview-body-html {
		overflow: hidden;
	}

</style>
