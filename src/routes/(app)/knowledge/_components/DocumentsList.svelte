<script lang="ts">
import { onMount, tick } from "svelte";
import { fade } from "svelte/transition";
import {
	MOTION_DURATION,
	MOTION_EASE,
	reducedMotionAware,
} from "$lib/utils/motion";
import {
	EXPORT_ARTIFACT_DOCUMENT_FORMATS,
	type ExportArtifactDocumentFormat,
	subscribeArtifactChanges,
} from "$lib/client/api/artifacts";
import {
	currentArtifactMoment,
	NO_OBSERVED_ARTIFACT_MOMENTS,
	type ObservedArtifactMoments,
	observeArtifactMoment,
} from "$lib/client/artifact-versions";
import { latestMomentPhrase } from "$lib/components/artifacts/history/moment-phrase";
import { createExtractionAnnouncer } from "$lib/client/extraction-announcements";
import { prewarmDocumentPreview } from "$lib/client/document-preview-prewarm";
import type { KnowledgeDocumentItem } from "./documents-table";
import {
	partitionUploadableFiles,
	type UploadTypeRefusal,
} from "$lib/utils/file-drag";
import { UPLOAD_REJECT_I18N_KEYS } from "$lib/utils/clipboard-attachments";
import {
	buildAcceptAttribute,
	FILE_FAMILY_ORDER,
	fileExtension,
	type FileFamily,
	getCategory,
	getEntryByFilename,
	getEntryByMimeType,
} from "$lib/shared/file-types";
import { disabledFileTypeIds } from "$lib/stores/upload-format-gate";
import {
	maxFileUploadSizeBytes,
	maxFileUploadSizeMb,
} from "$lib/stores/upload-limits";
import { formatByteSize, formatCountBadge } from "$lib/utils/format";
import { formatMediumDateTime } from "$lib/utils/time";
import { readErrorPayload } from "$lib/client/api/http";
import { captureSessionRequest } from "$lib/stores/session";
import { type I18nKey, t } from "$lib/i18n";
import {
	AppWindow,
	ArrowDown,
	ArrowDownUp,
	ArrowUp,
	Ellipsis,
	LayoutList,
	SquareCheck,
	Download,
	Eye,
	FileText,
	Film,
	Folder,
	Image,
	LayoutDashboard,
	ListFilter,
	Search,
	Paperclip,
	PanelRightOpen,
	Presentation,
	SquarePen,
	Table,
	Trash2,
	Upload,
	RotateCw,
	X,
} from "@lucide/svelte";
import type { Component } from "svelte";
import type { KnowledgeDocumentKindFilter } from "$lib/server/services/knowledge";
import type { ArtifactKind } from "$lib/shared/artifacts/kinds";
import Menu from "$lib/components/ui/Menu.svelte";
import { showToast } from "$lib/stores/toast";
import { uiLanguage } from "$lib/stores/settings";
import Spinner from "$lib/components/ui/Spinner.svelte";
import PictureThumb from "$lib/components/artifacts/image/PictureThumb.svelte";
import ItemGrid from "$lib/components/artifacts/ItemGrid.svelte";
import FileTypeIcon from "$lib/components/ui/FileTypeIcon.svelte";
import ListGridToggle from "$lib/components/ui/ListGridToggle.svelte";
import {
	canCancelExtraction,
	canOpenDocument,
	canRetryExtraction,
	compareDocuments,
	deriveArtifactMoment,
	DOCUMENT_TYPE_FILTER_ORDER,
	deriveDocumentStatus,
	deriveDocumentVersion,
	type DocumentsView,
	type DocumentTypeFilter,
	documentThumbnail,
	extractionDetailKey,
	extractionRowStatusKey,
	getDocumentKind,
	hasNormalisedVersion,
	isExtractionInProgress,
	isImageWithNoText,
	nextSortDirection,
	readDocumentsView,
	writeDocumentsView,
} from "./documents-table";

// The newest version of an artifact-family row says what happened last (ruling 76,
// A1), and a save or an Alfy edit made in the panel opened from this table reaches
// the row at once: the client API announces every version it hears of.
let observedMoments = $state.raw<ObservedArtifactMoments>(
	NO_OBSERVED_ARTIFACT_MOMENTS,
);
onMount(() =>
	subscribeArtifactChanges((change) => {
		if (change.type !== "version") return;
		observedMoments = observeArtifactMoment(
			observedMoments,
			change.artifactId,
			{
				version: change.version,
				at: change.updatedAt,
				author: change.author,
				kind: change.kind,
			},
		);
	}),
);

// Version is a column but not a sort key: the server-side library sort
// (see +page.server.ts) offers name/size/type/date only, and a client-side
// version sort would silently reorder one page out of six.
type DocumentSortKey = "name" | "size" | "type" | "date";
type SortDirection = "asc" | "desc";

/** The Name column's icon for a `kind`-bearing row — the mockup's own choice
 *  throughout surfaces §4–§6. `LayoutDashboard` (Canvas) is verified against
 *  the installed `@lucide/svelte` per this slice's own Global Constraints. */
const ARTIFACT_KIND_ICONS: Partial<Record<ArtifactKind, Component>> = {
	document: SquarePen,
	app: AppWindow,
	canvas: LayoutDashboard,
	slides: Presentation,
	image: Image,
	video: Film,
};

interface DocumentsListProps {
	documents: KnowledgeDocumentItem[];
	loading?: boolean;
	paginationLimit?: number;
	currentPage?: number;
	startPage?: number;
	totalDocuments?: number;
	totalPages?: number;
	searchQuery?: string;
	sortKey?: DocumentSortKey;
	sortDirection?: SortDirection;
	serverManaged?: boolean;
	bulkDeleteSuccessVersion?: number;
	onPageChange?: (page: number) => void;
	onSearchQueryChange?: (query: string) => void;
	onSortChange?: (
		sortKey: DocumentSortKey,
		sortDirection: SortDirection,
	) => void;
	onSelect?: (document: KnowledgeDocumentItem) => void;
	onDelete?: (documentId: string) => void;
	onBulkDelete?: (documentIds: string[]) => Promise<boolean>;
	onDownload?: (documentId: string) => void;
	/**
	 * A Document's or an App's Download from its row: the page makes the file,
	 * follows the job and hands it to the browser, and reports a failure in a retry
	 * toast (friction audit F23). Settles when the file has been handed over.
	 */
	onDownloadArtifact?: (
		document: KnowledgeDocumentItem,
		format: ExportArtifactDocumentFormat | "html",
	) => void | Promise<void>;
	onUpload?: (files: File[]) => void | Promise<void>;
	/**
	 * Called with the SOURCE artifact id (`displayArtifactId`) — the extraction
	 * ledger is keyed on the artifact, not on the job, so a pre-ledger document
	 * with a synthesised job id can still be retried.
	 */
	onRetryExtraction?: (artifactId: string) => void | Promise<void>;
	onCancelExtraction?: (artifactId: string) => void | Promise<void>;
	/**
	 * "Read this document again, better." Only ever called with a tier the
	 * server itself offered through `onLoadReextractTiers`.
	 */
	onReextract?: (artifactId: string, tier: string) => void | Promise<void>;
	/**
	 * The tiers the backend serves. Asked for when a menu opens rather than
	 * with the page: the answer costs a capability probe and is the same for
	 * every row, so a library nobody re-extracts pays nothing for it.
	 */
	onLoadReextractTiers?: (artifactId: string) => Promise<string[]>;
	/**
	 * The projects that know each document, by `displayArtifactId` — the id a
	 * link is stored against. Absent means "not asked"; a document no project
	 * knows is simply not a key, which is how a row draws no token at all.
	 * The page resolves the whole page of rows in one call, so this list never
	 * becomes a request per row.
	 */
	linkedProjectsByArtifactId?: Record<string, string[]>;
	/** Selected kinds, with an empty list showing every kind. */
	typeFilters?: readonly DocumentTypeFilter[];
	onTypeFiltersChange?: (filters: DocumentTypeFilter[]) => void;
	projectOnly?: boolean;
	onProjectOnlyChange?: (projectOnly: boolean) => void;
	onClearFilters?: () => void;
	/** Counted server-side, independent of pagination and of `typeFilters`
	 *  itself — see `LogicalDocumentPageResult.countsByKind`. */
	countsByKind?: Record<KnowledgeDocumentKindFilter, number>;
	/**
	 * Ruling 60's second-tier filter, live only under Files.
	 * `null`/absent means "All files".
	 */
	fileFamilyFilter?: FileFamily | null;
	onFileFamilyFilterChange?: (family: FileFamily | null) => void;
	/** The Files bucket's own breakdown — see `LogicalDocumentPageResult.countsByFileFamily`. */
	countsByFileFamily?: Record<FileFamily, number>;
}

let {
	documents,
	loading = false,
	paginationLimit = 20,
	currentPage = 1,
	startPage = 1,
	totalDocuments,
	totalPages: serverTotalPages,
	searchQuery = "",
	sortKey = "date",
	sortDirection = "desc",
	serverManaged = false,
	bulkDeleteSuccessVersion = 0,
	onPageChange,
	onSearchQueryChange,
	onSortChange,
	onSelect,
	onDelete,
	onBulkDelete,
	onDownload,
	onDownloadArtifact,
	onUpload,
	onRetryExtraction,
	onCancelExtraction,
	onReextract,
	onLoadReextractTiers,
	linkedProjectsByArtifactId = {},
	typeFilters = [],
	onTypeFiltersChange,
	projectOnly = false,
	onProjectOnlyChange,
	onClearFilters,
	countsByKind,
	fileFamilyFilter = null,
	onFileFamilyFilterChange,
	countsByFileFamily,
}: DocumentsListProps = $props();

// Only the Pictures list/grid preference persists. Table is a desktop choice for other filters.
let picturesView = $state<DocumentsView>(readDocumentsView());
let tableRequested = $state(false);
let paneWidth = $state(0);
let documentsPane = $state<HTMLElement>();
let selecting = $state(false);
let rowMenu = $state<{
	id: string;
	trigger: HTMLElement;
	panel: "actions" | "download" | "reextract";
} | null>(null);
const gridOffered = $derived(
	typeFilters.length === 1 && typeFilters[0] === "image",
);
const tableOffered = $derived(!gridOffered && paneWidth >= 640);
$effect(() => {
	const pane = documentsPane;
	if (!pane) return;
	const measure = () => (paneWidth = pane.clientWidth);
	measure();
	if (typeof ResizeObserver === "undefined") return;
	const observer = new ResizeObserver(measure);
	observer.observe(pane);
	return () => observer.disconnect();
});
const shownView = $derived(
	gridOffered
		? picturesView
		: tableOffered && tableRequested
			? "table"
			: "list",
);

function choosePicturesView(view: DocumentsView): void {
	picturesView = view;
	writeDocumentsView(view);
}

function closeRowMenu() {
	rowMenu?.trigger.focus({ preventScroll: true });
	rowMenu = null;
}

function endSelection() {
	selecting = false;
	clearSelection();
}

$effect(() => {
	if (shownView === "grid") endSelection();
});

/**
 * The projects that know one document. Names rather than a count, because the
 * count is the visible words and the names are the only thing that can say
 * *which* projects without the row growing a menu.
 */
function linkedProjectNames(displayArtifactId: string): string[] {
	return linkedProjectsByArtifactId[displayArtifactId] ?? [];
}

const rowReveal = reducedMotionAware(fade);
let filterOpen = $state(false);
let filterTrigger = $state<HTMLButtonElement>();
let searchInput = $state<HTMLInputElement>();
const sortKeys = ["date", "name", "type", "size"] as const;
const sortDirections = {
	date: ["desc", "asc"],
	name: ["asc", "desc"],
	type: ["asc", "desc"],
	size: ["desc", "asc"],
} as const;

function kindLabelKey(filter: DocumentTypeFilter) {
	return `knowledge.documents.filter.${filter}` as const;
}

function fileFamilyLabelKey(family: FileFamily) {
	return `knowledge.documents.fileFamily.${family}` as const;
}

const visibleFileFamilies = $derived(
	countsByFileFamily
		? FILE_FAMILY_ORDER.filter(
				(family) =>
					countsByFileFamily[family] > 0 || family === fileFamilyFilter,
			)
		: [],
);

function toggleKind(filter: DocumentTypeFilter) {
	onTypeFiltersChange?.(
		typeFilters.includes(filter)
			? typeFilters.filter((kind) => kind !== filter)
			: [...typeFilters, filter],
	);
}

function setSort(key: DocumentSortKey, direction: SortDirection) {
	activeSortKey = key;
	activeSortDirection = direction;
	onSortChange?.(key, direction);
}

// Artifact ids with a Retry/Cancel round trip in flight. Local to the row so
// a slow endpoint disables exactly the button that was pressed, and so a
// double click cannot enqueue the same action twice.
let extractionActionIds = $state<Set<string>>(new Set());

// The polite live region's one sentence. The list re-renders on every poll,
// so this is driven by `changed()` rather than by the rows themselves: a
// region bound to the DTO would read the same status back at a screen-reader
// user once a second for the whole length of a read.
let extractionAnnouncement = $state("");
const extractionAnnouncer = createExtractionAnnouncer();

$effect(() => {
	const changed = extractionAnnouncer.changed(
		documents.flatMap((document) =>
			document.extraction
				? [
						{
							artifactId: document.displayArtifactId,
							name: document.name,
							job: document.extraction,
						},
					]
				: [],
		),
	);
	if (changed.length === 0) return;
	// One string for the whole batch, so five documents settling together is
	// one announcement rather than five. The words are the Status cell's own
	// (an image with no text in it is announced as that, not as a failure).
	extractionAnnouncement = changed
		.map((entry) => {
			const file = documents.find(
				(candidate) => candidate.displayArtifactId === entry.artifactId,
			);
			return `${entry.name}: ${$t(
				extractionRowStatusKey(
					file ?? { name: entry.name, mimeType: null },
					entry.job,
				),
			)}`;
		})
		.join(". ");
});

// Selection state
let selectedIds = $state<Set<string>>(new Set());

// Drag-drop state
let isDragOver = $state(false);
let dragCounter = $state(0);
let fileInputRef = $state<HTMLInputElement | undefined>(undefined);
let isUploading = $state(false);
let localSearchQuery = $state("");
let activeSortKey = $state<DocumentSortKey>("date");
let activeSortDirection = $state<SortDirection>("desc");
let activeFilterCount = $derived(
	typeFilters.length +
		Number(Boolean(fileFamilyFilter)) +
		Number(projectOnly) +
		Number(activeSortKey !== "date" || activeSortDirection !== "desc"),
);
let searchDebounce: ReturnType<typeof setTimeout> | null = null;
let expandedAiVersions = $state<Set<string>>(new Set());
let aiVersionContent = $state<
	Record<
		string,
		{ loading: boolean; text: string | null; error: string | null }
	>
>({});
const aiVersionAborts = new Map<string, AbortController>();

// Selection derived state
const selectedCount = $derived(selectedIds.size);
const isAllSelected = $derived.by(() => {
	if (paginatedDocuments.length === 0) return false;
	return paginatedDocuments.every((doc) => selectedIds.has(doc.id));
});
const isIndeterminate = $derived.by(() => {
	if (paginatedDocuments.length === 0) return false;
	const selectedOnPage = paginatedDocuments.filter((doc) =>
		selectedIds.has(doc.id),
	).length;
	return selectedOnPage > 0 && selectedOnPage < paginatedDocuments.length;
});

$effect(() => {
	const query = searchQuery;
	if (!searchDebounce) localSearchQuery = query;
});

$effect(() => {
	activeSortKey = sortKey;
	activeSortDirection = sortDirection;
});

$effect(() => {
	return () => {
		if (searchDebounce) {
			clearTimeout(searchDebounce);
		}
		for (const controller of aiVersionAborts.values()) {
			controller.abort();
		}
		aiVersionAborts.clear();
	};
});

// A window change can hide selected rows even when the last page increases.
$effect(() => {
	const currentPageValue = currentPage;
	const startPageValue = startPage;
	return () => {
		if (currentPageValue > currentPage || startPageValue !== startPage) {
			selectedIds = new Set();
		}
	};
});

// Clamp currentPage to valid range when totalPages shrinks
$effect(() => {
	if (totalPages > 0 && currentPage > totalPages) {
		onPageChange?.(totalPages);
	} else if (totalPages === 0 && currentPage > 1) {
		onPageChange?.(1);
	}
});

// Clear selection when bulk delete succeeds (parent signals via version increment)
$effect(() => {
	const currentVersion = bulkDeleteSuccessVersion;
	return () => {
		if (
			currentVersion !== bulkDeleteSuccessVersion &&
			bulkDeleteSuccessVersion > 0
		) {
			selectedIds = new Set();
		}
	};
});

// The per-file upload limit and the accepted types both come from one place
// now: the store the SSR shell and every upload intent write to, and the
// shared file-type registry. The literals they replaced were the fourth copy
// of 100 MB and the only hand-maintained accept string in the app.
//
// Phase 5: no longer a `const`. The MinerU-4 gate (spec D6) can narrow the
// offered set at runtime, so the `<input accept>` and the drop filter below
// both read THIS derived string — one source, and they cannot disagree about
// what the page offers. An open gate (the default, and the failure mode)
// yields the memoised full string.
let acceptedFileTypes = $derived(
	buildAcceptAttribute("knowledge", $disabledFileTypeIds),
);

function handleDragEnter(event: DragEvent) {
	event.preventDefault();
	event.stopPropagation();
	dragCounter += 1;
	if (event.dataTransfer?.types.includes("Files")) {
		isDragOver = true;
	}
}

function handleDragLeave(event: DragEvent) {
	event.preventDefault();
	event.stopPropagation();
	dragCounter -= 1;
	if (dragCounter === 0) {
		isDragOver = false;
	}
}

function handleDragOver(event: DragEvent) {
	event.preventDefault();
	event.stopPropagation();
}

/**
 * What a fully refused drop says.
 *
 * A drop that failed for ONE reason gets that reason's own sentence — the
 * same one the upload endpoint would have answered with, and the one that
 * ends in what to do instead ("Unpack it and upload the files inside.").
 * Anything else keeps the generic line: a batch refused for three different
 * reasons has no single remedy, and presenting one file's problem as the
 * batch's would be worse than saying less.
 *
 * The count matters because two of the four messages name a file: they are
 * used for a batch only when every file in it also shares an extension, so
 * "EPUB files aren't supported yet" is true of all of them.
 */
function dropRefusalMessage(refusals: readonly UploadTypeRefusal[]): string {
	const first = refusals[0];
	if (!first) return $t("knowledge.dropNoValidFiles");

	const oneReason = refusals.every(
		(refusal) => refusal.reason === first.reason,
	);
	const speaksForAll =
		refusals.length === 1 ||
		refusals.every((refusal) => refusal.ext === first.ext);
	if (!oneReason || !speaksForAll) return $t("knowledge.dropNoValidFiles");

	return $t(UPLOAD_REJECT_I18N_KEYS[first.reason] as I18nKey, {
		name: first.name,
		ext: first.ext,
	});
}

async function handleDrop(event: DragEvent) {
	event.preventDefault();
	event.stopPropagation();
	isDragOver = false;
	dragCounter = 0;

	const files = event.dataTransfer?.files;
	if (!files || files.length === 0) return;

	const { valid, rejectedUnsupportedType, rejectedTooLarge, refusals } =
		partitionUploadableFiles(Array.from(files), {
			acceptedTypes: acceptedFileTypes,
			maxFileSizeBytes: $maxFileUploadSizeBytes,
		});

	// Surface rejections to the user. If some files were fine we still upload
	// them; only fully-invalid batches are aborted.
	if (rejectedTooLarge.length > 0) {
		showToast({
			type: "error",
			message: $t("knowledge.dropFileTooLarge", {
				limit: formatByteSize($maxFileUploadSizeBytes, {
					trimWholeUnits: true,
				}),
			}),
		});
	} else if (rejectedUnsupportedType.length > 0 && valid.length === 0) {
		showToast({ type: "error", message: dropRefusalMessage(refusals) });
	}

	if (valid.length === 0) return;

	await processUpload(valid);
}

function handleUploadClick() {
	fileInputRef?.click();
}

async function handleFileSelect(event: Event) {
	const input = event.target as HTMLInputElement;
	const files = input.files;
	if (!files || files.length === 0) return;

	await processUpload(Array.from(files));

	// Reset input for reuse
	input.value = "";
}

async function processUpload(files: File[]) {
	if (!onUpload || files.length === 0) return;

	isUploading = true;
	try {
		await onUpload(files);
	} catch (error) {
		console.error("Upload failed:", error);
		showToast({
			type: "error",
			message: $t("knowledge.uploadFailedFallback"),
			actionLabel: $t("common.tryAgain"),
			onAction: () => {
				void processUpload(files);
			},
		});
	} finally {
		isUploading = false;
	}
}

// ---- sticky column header ------------------------------------------------
function normalizeText(value: string | null | undefined): string {
	return (value ?? "").toLowerCase().trim();
}

function tokenizeQuery(query: string): string[] {
	return normalizeText(query)
		.split(/\s+/)
		.filter((term) => term.length > 1);
}

function scoreTermMatches(
	target: string,
	terms: string[],
	weight: number,
): number {
	if (!target || terms.length === 0) return 0;
	let score = 0;
	for (const term of terms) {
		if (target.includes(term)) {
			score += weight;
		}
	}
	return score;
}

function scoreDocumentForSearch(
	document: KnowledgeDocumentItem,
	query: string,
): number {
	const normalizedQuery = normalizeText(query);
	if (!normalizedQuery) return 1;

	const terms = tokenizeQuery(normalizedQuery);
	const name = normalizeText(document.name);
	const label = normalizeText(document.documentLabel ?? null);
	const role = normalizeText(document.documentRole ?? null);
	const summary = normalizeText(document.summary ?? null);
	const kind = getDocumentKind(document);

	let score = 0;

	if (name.includes(normalizedQuery)) score += 70;
	if (label?.includes(normalizedQuery)) score += 60;
	if (summary?.includes(normalizedQuery)) score += 28;
	if (role?.includes(normalizedQuery)) score += 18;
	if (kind.includes(normalizedQuery)) score += 12;

	score += scoreTermMatches(name, terms, 18);
	score += scoreTermMatches(label, terms, 15);
	score += scoreTermMatches(summary, terms, 6);
	score += scoreTermMatches(role, terms, 5);

	return score;
}

const searchedDocuments = $derived.by(() => {
	if (serverManaged) {
		return documents.map((document) => ({ document, score: 0 }));
	}
	const query = normalizeText(localSearchQuery);
	if (!query) {
		return documents.map((document) => ({ document, score: 0 }));
	}

	return documents
		.map((document) => ({
			document,
			score: scoreDocumentForSearch(document, query),
		}))
		.filter((entry) => entry.score > 0);
});

const sortedDocuments = $derived.by(() => {
	if (serverManaged) {
		return documents;
	}
	const entries = [...searchedDocuments];

	entries.sort((leftEntry, rightEntry) => {
		// When searching, preserve relevance as highest priority.
		if (
			localSearchQuery.trim().length > 0 &&
			leftEntry.score !== rightEntry.score
		) {
			return rightEntry.score - leftEntry.score;
		}
		return compareDocuments(
			leftEntry.document,
			rightEntry.document,
			activeSortKey,
			activeSortDirection,
		);
	});

	return entries.map((entry) => entry.document);
});

// Filter out normalized_document artifacts — they are bundled inside the source document row.
const displayDocuments = $derived(
	sortedDocuments.filter((doc) => doc.type !== "normalized_document"),
);
const displayDocumentCount = $derived(
	serverManaged
		? (totalDocuments ?? displayDocuments.length)
		: displayDocuments.length,
);

// Pagination
const totalPages = $derived(
	serverManaged
		? (serverTotalPages ?? Math.ceil(displayDocumentCount / paginationLimit))
		: Math.ceil(displayDocuments.length / paginationLimit),
);
const paginatedDocuments = $derived.by(() => {
	if (serverManaged) {
		return displayDocuments;
	}
	return displayDocuments.slice(0, currentPage * paginationLimit);
});

const tableColumns = ["name", "type", "date", "size"] as const;
const documentGroups = $derived.by(() => {
	if (activeSortKey !== "date" || localSearchQuery.trim()) {
		return [{ label: "", documents: paginatedDocuments }];
	}
	const now = new Date();
	const weekStart = new Date(
		now.getFullYear(),
		now.getMonth(),
		now.getDate() - ((now.getDay() + 6) % 7),
	);
	const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
	const monthFormat = new Intl.DateTimeFormat($uiLanguage, { month: "long" });
	const yearMonthFormat = new Intl.DateTimeFormat($uiLanguage, {
		month: "long",
		year: "numeric",
	});
	const groups = new Map<string, KnowledgeDocumentItem[]>();
	for (const item of paginatedDocuments) {
		const date = new Date(item.createdAt);
		let label: string;
		if (date >= weekStart) label = $t("knowledge.thisWeek");
		else if (date >= monthStart) label = $t("knowledge.earlierThisMonth");
		else if (!Number.isFinite(date.getTime())) label = $t("knowledge.date");
		else
			label = (
				date.getFullYear() === now.getFullYear() ? monthFormat : yearMonthFormat
			).format(date);
		const items = groups.get(label);
		if (items) items.push(item);
		else groups.set(label, [item]);
	}
	return [...groups].map(([label, documents]) => ({ label, documents }));
});

const hasResultFilters = $derived(
	localSearchQuery.trim().length > 0 ||
		typeFilters.length > 0 ||
		projectOnly ||
		Boolean(fileFamilyFilter),
);
const showInitialEmptyState = $derived(
	documents.length === 0 && displayDocumentCount === 0 && !hasResultFilters,
);

function toggleSort(nextSortKey: DocumentSortKey) {
	setSort(
		nextSortKey,
		nextSortDirection(activeSortKey, activeSortDirection, nextSortKey),
	);
}

function handleSearchInput() {
	if (!serverManaged) return;
	if (searchDebounce) {
		clearTimeout(searchDebounce);
	}
	const query = localSearchQuery;
	searchDebounce = setTimeout(() => {
		searchDebounce = null;
		localSearchQuery = query;
		onSearchQueryChange?.(query);
	}, 250);
}

async function toggleAiVersion(documentId: string, promptArtifactId: string) {
	const next = new Set(expandedAiVersions);
	if (next.has(documentId)) {
		next.delete(documentId);
		expandedAiVersions = next;
		return;
	}

	next.add(documentId);
	expandedAiVersions = next;

	if (aiVersionContent[promptArtifactId]) return;

	aiVersionAborts.get(promptArtifactId)?.abort();
	const controller = new AbortController();
	aiVersionAborts.set(promptArtifactId, controller);

	aiVersionContent = {
		...aiVersionContent,
		[promptArtifactId]: { loading: true, text: null, error: null },
	};

	try {
		const generation = captureSessionRequest();
		const response = await fetch(`/api/knowledge/${promptArtifactId}`, {
			signal: controller.signal,
		});
		if (!response.ok) {
			// Two things at once. `readErrorPayload` is how every centrally-routed
			// call notices an expired session — it reads the gate's
			// `x-session-expired` header off the response and raises the shell's
			// signed-out row — and this raw `fetch` bypassed it, so a 401 here
			// left the panel stuck with nothing on screen to explain it. And the
			// status code was interpolated into user-visible copy, which after
			// the 401 change read literally "Failed to load content (401)".
			await readErrorPayload(
				response,
				$t("knowledge.aiVersionLoadFailed"),
				generation,
			).catch(() => undefined);
			throw new Error($t("knowledge.aiVersionLoadFailed"));
		}
		const data = await response.json();
		const text = data?.artifact?.contentText ?? null;
		aiVersionContent = {
			...aiVersionContent,
			[promptArtifactId]: {
				loading: false,
				text,
				error: text ? null : $t("knowledge.aiVersionNoContent"),
			},
		};
	} catch (error) {
		if (error instanceof DOMException && error.name === "AbortError") return;
		aiVersionContent = {
			...aiVersionContent,
			[promptArtifactId]: {
				loading: false,
				text: null,
				error:
					error instanceof Error
						? error.message
						: $t("knowledge.aiVersionLoadFailed"),
			},
		};
	} finally {
		if (aiVersionAborts.get(promptArtifactId) === controller) {
			aiVersionAborts.delete(promptArtifactId);
		}
	}
}

function getAriaSort(
	column: DocumentSortKey,
): "none" | "ascending" | "descending" {
	if (activeSortKey !== column) return "none";
	return activeSortDirection === "asc" ? "ascending" : "descending";
}

/**
 * The type badge. NOT the canonical extension: canonicalising would print
 * "JPG" for a .jpeg and "MD" for a .markdown, which the old hand-written
 * chain never did. The file's own extension is the label; the registry is
 * consulted only for the one case the old code special-cased (.htm shows
 * "HTML") and for a file with no extension at all.
 */
function formatFileType(mimeType: string | null, filename: string): string {
	const extension = fileExtension(filename);
	if (!extension) {
		const byMime = getEntryByMimeType(mimeType);
		return byMime ? byMime.extensions[0].toUpperCase() : "FILE";
	}
	if (getEntryByFilename(filename)?.preview.kind === "html") return "HTML";
	return extension.toUpperCase();
}

/** The gallery's tiles for this page (Task 22): `ItemGrid` draws them. */
const gridTiles = $derived(
	paginatedDocuments.map((document) => ({
		id: document.id,
		title: document.name,
		meta: documentTypeLabel(document),
		icon: documentIcon(document),
		thumbnail: documentThumbnail(document),
		disabled: !canOpenDocument(document),
	})),
);

function documentById(
	id: string | undefined,
): KnowledgeDocumentItem | undefined {
	return paginatedDocuments.find((document) => document.id === id);
}

function openDocumentById(id: string): void {
	const document = documentById(id);
	if (document) openDocument(document);
}

/** A row's or tile's icon: its kind's, or its file type's. */
function documentIcon(document: KnowledgeDocumentItem): Component {
	return (
		(document.kind ? ARTIFACT_KIND_ICONS[document.kind] : undefined) ?? FileText
	);
}

/** A tile's second line: the kind, or the file's type (the row's Type pill, in words). */
function documentTypeLabel(document: KnowledgeDocumentItem): string {
	if (document.kind === "image") return $t("knowledge.picture");
	if (document.kind) return $t(`artifacts.type.${document.kind}`);
	if (
		document.documentOrigin === "skill_note" ||
		document.type === "skill_note"
	) {
		return $t("knowledge.skillNote");
	}
	if (
		document.documentOrigin === "generated" ||
		document.type === "generated_output"
	) {
		return $t("knowledge.generated");
	}
	return formatFileType(document.mimeType, document.name);
}

/**
 * A row's size: the bytes of the file it downloads, or a dash for a row with no
 * size of its own (a Document, a Canvas and an App are live-edited, so "0 B"
 * would claim a size they do not have; friction audit F23).
 */
function sizeLabel(document: KnowledgeDocumentItem): string {
	return document.sizeBytes == null
		? "—"
		: formatByteSize(document.sizeBytes, { trimWholeUnits: true });
}

// A document the reader has not finished with has no AI-facing version yet.
// Opening it would show an empty workspace, which reads as "this file is
// broken" rather than "this file is not ready", so the row stays inert until
// the ledger settles.
function openDocument(document: KnowledgeDocumentItem) {
	if (!canOpenDocument(document)) return;
	onSelect?.(document);
}

async function runExtractionAction(
	event: MouseEvent,
	artifactId: string,
	action: ((artifactId: string) => void | Promise<void>) | undefined,
) {
	event.stopPropagation();
	if (!action || extractionActionIds.has(artifactId)) return;
	// Retry requeues the job, so the button that was pressed usually unmounts
	// with the verdict that justified it. Remember the row: it is focusable in
	// its own right, and it is where a keyboard user should land rather than
	// on `<body>` at the top of the page.
	const row = (event.currentTarget as HTMLElement | null)?.closest<HTMLElement>(
		".document-row",
	);
	extractionActionIds = new Set(extractionActionIds).add(artifactId);
	try {
		await action(artifactId);
	} finally {
		const next = new Set(extractionActionIds);
		next.delete(artifactId);
		extractionActionIds = next;
		await tick();
		restoreRowFocus(row);
	}
}

// ── Re-extract at a different quality ──────────────────────────────────────

/**
 * The tiers, worst to best. The menu is ordered by this rather than by the
 * server's reply so the list reads as a ladder, and so "everything at or below
 * where this document already is" is a prefix rather than a set membership
 * test.
 */
const REEXTRACT_TIERS = ["flash", "basic", "standard", "advanced"] as const;
const REEXTRACT_TIER_KEYS = {
	flash: "knowledge.extraction.reextract.tier.flash",
	basic: "knowledge.extraction.reextract.tier.basic",
	standard: "knowledge.extraction.reextract.tier.standard",
	advanced: "knowledge.extraction.reextract.tier.advanced",
} as const satisfies Record<(typeof REEXTRACT_TIERS)[number], I18nKey>;

type ReextractTierState =
	| { kind: "loading" }
	| { kind: "error" }
	| { kind: "ready"; tiers: string[] };

// One open menu at a time, keyed on the artifact. Tier lists are cached per
// artifact for the life of the page: they come from one server-wide probe, and
// re-asking on every open would make the menu feel slower than it is.
let reextractTiers = $state<Record<string, ReextractTierState>>({});

/**
 * Re-extraction is a MinerU-route promise: a direct-text upload has no tiers
 * to choose between, and a generated output has no source bytes at all. A row
 * with no producer recorded is a pre-Phase-4 document, which is exactly the
 * case this action exists for (D12 — no automatic backfill).
 */
function canReextractDocument(document: KnowledgeDocumentItem): boolean {
	const job = document.extraction;
	if (!job || isExtractionInProgress(document)) return false;
	if (job.intakeRoute !== "mineru") return false;
	const producer = document.extractionProducer;
	return !producer || producer === "mineru";
}

function isKnownReextractTier(
	tier: string,
): tier is (typeof REEXTRACT_TIERS)[number] {
	return (REEXTRACT_TIERS as readonly string[]).includes(tier);
}

/** Server order is ignored; the ladder's order is the one a user reads. */
function orderedReextractTiers(tiers: string[]): string[] {
	return REEXTRACT_TIERS.filter((tier) => tiers.includes(tier));
}

/**
 * A second guard, not the only one. `GET .../reextract` now filters the list
 * down to tiers strictly ABOVE the document's own, and POST refuses a lower or
 * equal one outright, so this normally has nothing left to disable. It stays
 * for a row whose `extractionTier` is fresher than the tier list beside it —
 * then the menu says "already at this quality" rather than offering a request
 * the server will refuse.
 */
function isReextractTierDisabled(
	document: KnowledgeDocumentItem,
	tier: string,
): boolean {
	const current = document.extractionTier;
	if (!current || !isKnownReextractTier(current)) return false;
	return (
		REEXTRACT_TIERS.indexOf(tier as (typeof REEXTRACT_TIERS)[number]) <=
		REEXTRACT_TIERS.indexOf(current)
	);
}

async function loadReextractTiers(artifactId: string) {
	if (reextractTiers[artifactId]?.kind === "ready") return;
	if (!onLoadReextractTiers) {
		reextractTiers = { ...reextractTiers, [artifactId]: { kind: "error" } };
		return;
	}
	reextractTiers = { ...reextractTiers, [artifactId]: { kind: "loading" } };
	try {
		const tiers = await onLoadReextractTiers(artifactId);
		reextractTiers = {
			...reextractTiers,
			[artifactId]: { kind: "ready", tiers },
		};
	} catch {
		// The reason is the page's to report (it owns the error toast); the
		// menu only has to stop claiming it is still loading.
		reextractTiers = { ...reextractTiers, [artifactId]: { kind: "error" } };
	}
}

async function chooseReextractTier(
	event: MouseEvent,
	document_: KnowledgeDocumentItem,
	tier: string,
) {
	event.stopPropagation();
	const artifactId = document_.displayArtifactId;
	if (!onReextract || extractionActionIds.has(artifactId)) return;
	const trigger = rowMenu?.trigger;
	closeRowMenu();
	extractionActionIds = new Set(extractionActionIds).add(artifactId);
	try {
		await onReextract(artifactId, tier);
		// The status announcer only speaks when a job's STATUS changes, and a
		// document going from "Ready" to "Queued" via a menu the user just used
		// deserves a sentence of its own.
		extractionAnnouncement = $t("knowledge.extraction.reextract.queued", {
			name: document_.name,
			tier: isKnownReextractTier(tier) ? $t(REEXTRACT_TIER_KEYS[tier]) : tier,
		});
	} finally {
		const next = new Set(extractionActionIds);
		next.delete(artifactId);
		extractionActionIds = next;
		await tick();
		trigger?.focus();
	}
}

function restoreRowFocus(row: HTMLElement | null | undefined) {
	if (!row?.isConnected) return;
	const active = document.activeElement;
	// Still inside the row (the button survived, or the user moved on
	// themselves): leave it alone.
	if (active && active !== document.body && row.contains(active)) return;
	row.querySelector<HTMLElement>(".document-more")?.focus();
}

function handleDocumentPreviewIntent(document: KnowledgeDocumentItem) {
	void prewarmDocumentPreview(document);
}

let preparingDownloadIds = $state(new Set<string>());
async function chooseDownloadFormat(
	event: MouseEvent,
	document_: KnowledgeDocumentItem,
	format: ExportArtifactDocumentFormat | "html",
) {
	event.stopPropagation();
	const artifactId = document_.displayArtifactId;
	if (!onDownloadArtifact || preparingDownloadIds.has(artifactId)) return;
	closeRowMenu();
	preparingDownloadIds = new Set(preparingDownloadIds).add(artifactId);
	try {
		await onDownloadArtifact(document_, format);
	} finally {
		const next = new Set(preparingDownloadIds);
		next.delete(artifactId);
		preparingDownloadIds = next;
	}
}

// Selection handlers
function toggleSelection(documentId: string) {
	const next = new Set(selectedIds);
	if (next.has(documentId)) {
		next.delete(documentId);
	} else {
		next.add(documentId);
	}
	selectedIds = next;
}

function toggleSelectAll() {
	if (isAllSelected) {
		// Deselect all on current page
		const next = new Set(selectedIds);
		for (const doc of paginatedDocuments) {
			next.delete(doc.id);
		}
		selectedIds = next;
	} else {
		// Select all on current page
		const next = new Set(selectedIds);
		for (const doc of paginatedDocuments) {
			next.add(doc.id);
		}
		selectedIds = next;
	}
}

function clearSelection() {
	selectedIds = new Set();
}

async function handleBulkDelete(): Promise<boolean> {
	if (selectedIds.size === 0) return false;
	if (!onBulkDelete) return false;

	const idsToDelete = Array.from(selectedIds);
	try {
		const success = await onBulkDelete(idsToDelete);
		// Only clear selection if delete was explicitly successful
		if (success === true) {
			endSelection();
		}
		return success;
	} catch {
		// Keep selection on error so user can retry
		return false;
	}
}
</script>

{#snippet statusContent(document: KnowledgeDocumentItem, badge: ReturnType<typeof deriveDocumentStatus>, busy: boolean)}
	{#if badge?.kind === 'extraction'}
		{@const job = badge.job}
		{@const detailKey = extractionDetailKey(job, document)}
		<span
			class="extraction-badge"
			class:is-failed={job.status === 'failed' && !isImageWithNoText(document, job)}
			class:is-canceled={job.status === 'canceled'}
			data-testid="extraction-status"
			data-extraction-status={job.status}
			title={detailKey ? $t(detailKey) : undefined}
		>
			{#if job.status !== 'failed' && job.status !== 'canceled'}
				<Spinner size={12} />
			{/if}
			{$t(extractionRowStatusKey(document, job))}
		</span>
		{#if detailKey}
			<span class="extraction-detail">{$t(detailKey)}</span>
		{/if}
		{#if job.attemptCount > 1 && job.status !== 'succeeded'}
			<span class="extraction-attempt">
				{$t('knowledge.extraction.attempt', {
					current: job.attemptCount,
					max: job.maxAttempts,
				})}
			</span>
		{/if}
		<span class="extraction-actions document-verdict-actions">
			{#if canRetryExtraction(document)}
				<button
					type="button"
					class="extraction-action"
					data-testid="extraction-retry"
					disabled={busy}
					aria-busy={busy}
					aria-label={$t('knowledge.extraction.retryLabel', { name: document.name })}
					title={$t('knowledge.extraction.retryLabel', { name: document.name })}
					onclick={(e) => runExtractionAction(e, document.displayArtifactId, onRetryExtraction)}
				>
					<RotateCw size={13} strokeWidth={2} aria-hidden="true" />
					{busy ? $t('knowledge.extraction.busy') : $t('knowledge.extraction.retry')}
				</button>
			{/if}
			{#if canCancelExtraction(document)}
				<button
					type="button"
					class="extraction-action"
					data-testid="extraction-cancel"
					disabled={busy}
					aria-busy={busy}
					aria-label={$t('knowledge.extraction.cancelLabel', { name: document.name })}
					title={$t('knowledge.extraction.cancelLabel', { name: document.name })}
					onclick={(e) => runExtractionAction(e, document.displayArtifactId, onCancelExtraction)}
				>
					<X size={13} strokeWidth={2} aria-hidden="true" />
					{busy ? $t('knowledge.extraction.busy') : $t('knowledge.extraction.cancel')}
				</button>
			{/if}
		</span>
	{:else if badge?.kind === 'family' && badge.value === 'historical'}
		<span class="historical-badge">{$t('knowledge.historical')}</span>
	{:else if badge?.kind === 'family'}
		<span class="status-badge">{$t('knowledge.statusCurrent')}</span>
	{/if}
{/snippet}

{#snippet documentLead(document: KnowledgeDocumentItem)}
	{@const thumb = documentThumbnail(document)}
	{@const category = getCategory(document.name, document.mimeType)}
	{@const KindIcon = document.kind ? ARTIFACT_KIND_ICONS[document.kind] : undefined}
	<span class="list-lead document-lead" class:list-lead--thumb={thumb !== null} data-testid="file-icon" data-file-category={category}>
		{#if thumb}
			<PictureThumb {...thumb} testId="document-thumb" />
		{:else if KindIcon}
			<KindIcon size={18} aria-hidden="true" />
		{:else}
			<FileTypeIcon {category} size={18} />
		{/if}
	</span>
{/snippet}

{#snippet documentFacts(document: KnowledgeDocumentItem)}
	{@const version = deriveDocumentVersion(document)}
	{@const projectNames = linkedProjectNames(document.displayArtifactId)}
	{@const moment = document.kind ? currentArtifactMoment(observedMoments, document.displayArtifactId, deriveArtifactMoment(document)) : null}
	{@const phrase = moment && document.kind ? latestMomentPhrase(document.kind, moment, $t) : null}
	<span class="list-meta document-facts" title={phrase?.text}>
		{#if shownView === 'list'}
			<span data-testid="document-kind">{documentTypeLabel(document)}</span>
			{#if document.sizeBytes != null}<span data-testid="document-size">{sizeLabel(document)}</span>{/if}
			<span>{formatMediumDateTime(document.createdAt)}</span>
		{/if}
		{#if phrase}
			<span title={phrase.text}>{phrase.text}</span>
		{:else if version.kind === 'original'}
			<span>{$t('knowledge.original')}</span>
		{:else if version.kind === 'version'}
			<span>v{version.versionNumber}</span>
		{/if}
		{#if projectNames.length > 0}
			<span class="project-link-token" data-testid="project-link-token" title={projectNames.join(', ')}>
				<Folder size={12} aria-hidden="true" />
				{projectNames.length === 1 ? $t('projects.linkedInLibraryOne') : $t('projects.linkedInLibrary', {count: projectNames.length})}
			</span>
		{/if}
	</span>
{/snippet}

{#snippet documentMain(document: KnowledgeDocumentItem)}
	<button type="button" class="list-main document-open" title={document.name}
		aria-label={document.name} disabled={!selecting && !canOpenDocument(document)}
		onclick={() => selecting ? toggleSelection(document.id) : openDocument(document)}
		onpointerenter={() => handleDocumentPreviewIntent(document)}
		onfocus={() => handleDocumentPreviewIntent(document)}>
		{@render documentLead(document)}
		<span class="list-text">
			<span class="list-title clamp document-title">{document.name}</span>
			{@render documentFacts(document)}
		</span>
	</button>
	{@render statusContent(document, deriveDocumentStatus(document), extractionActionIds.has(document.displayArtifactId))}
{/snippet}

{#snippet selectDocument(document: KnowledgeDocumentItem)}
	<label class="list-check">
		<input type="checkbox" class="checkbox" checked={selectedIds.has(document.id)}
			onchange={() => toggleSelection(document.id)}
			aria-label={$t('knowledge.selectDocument', {name: document.name})} />
	</label>
{/snippet}

{#snippet moreDocument(document: KnowledgeDocumentItem)}
	<button type="button" class="btn-icon-bare document-more" data-testid="knowledge-row-menu"
		aria-haspopup="menu" aria-expanded={rowMenu?.id === document.id}
		aria-label={$t('knowledge.rowMenu', {name: document.name})}
		onclick={(event) => {
			rowMenu = rowMenu?.id === document.id ? null : {id: document.id, trigger: event.currentTarget, panel: 'actions'};
		}}>
		<Ellipsis size={18} aria-hidden="true" />
	</button>
{/snippet}

{#snippet readPanel(document: KnowledgeDocumentItem)}
	{@const content = document.promptArtifactId ? aiVersionContent[document.promptArtifactId] : undefined}
	<div class="ai-version-panel">
		<div>
			<h4 class="ai-version-label">{$t('knowledge.whatAiSees')}</h4>
			<p class="ai-version-explainer">{$t('knowledge.whatAiSeesDescription')}</p>
		</div>
		{#if content?.loading}
			<div class="ai-version-loading"><Spinner size={16} /> {$t('knowledge.aiVersionLoading')}</div>
		{:else if content?.error}
			<div class="ai-version-error">{content.error}</div>
		{:else if content?.text}
			<pre class="ai-version-content">{content.text}</pre>
		{:else}
			<div class="ai-version-empty">{$t('knowledge.aiVersionNoContent')}</div>
		{/if}
	</div>
{/snippet}

{#snippet rowActions(document: KnowledgeDocumentItem, menu: NonNullable<typeof rowMenu>)}
	{@const id = document.displayArtifactId}
	{@const preparing = preparingDownloadIds.has(id)}
	{@const tiers = reextractTiers[id]}
	{#if menu.panel === 'actions'}
		<button type="button" class="menu-item" role="menuitem" data-testid="artifact-row-open"
			disabled={!canOpenDocument(document)} onclick={() => { openDocument(document); closeRowMenu(); }}>
			<PanelRightOpen size={16} aria-hidden="true" />{$t('knowledge.open')}
		</button>
		{#if !document.kind || document.kind === 'document' || document.kind === 'app'}
			<button type="button" class="menu-item" role="menuitem" data-testid="artifact-row-download" disabled={preparing}
				aria-busy={preparing} title={preparing ? $t('artifacts.document.export.preparing') : undefined}
				onclick={(event) => {
					if (document.kind === 'document') rowMenu = {...menu, panel: 'download'};
					else if (document.kind === 'app') void chooseDownloadFormat(event, document, 'html');
					else { onDownload?.(document.id); closeRowMenu(); }
				}}>
				<Download size={16} aria-hidden="true" />{$t('knowledge.download')}
			</button>
		{/if}
		{#if !document.kind}
			<button type="button" class="menu-item" role="menuitem" data-testid="what-ai-sees-button"
				disabled={!hasNormalisedVersion(document)}
				title={!hasNormalisedVersion(document) ? $t(isExtractionInProgress(document) ? 'knowledge.extraction.inProgressTooltip' : 'knowledge.noNormalisedVersion') : undefined}
				onclick={() => {
					if (document.promptArtifactId) void toggleAiVersion(document.id, document.promptArtifactId);
					closeRowMenu();
				}}>
				<Eye size={16} aria-hidden="true" />
				{$t(expandedAiVersions.has(document.id) ? 'knowledge.hideAiVersion' : 'knowledge.whatAiSees')}
			</button>
			{#if canReextractDocument(document)}
				<button type="button" role="menuitem" class="menu-item" data-testid="extraction-reextract-toggle"
					disabled={extractionActionIds.has(id)}
					onclick={() => {rowMenu = {...menu, panel: 'reextract'}; void loadReextractTiers(id);}}>
					<RotateCw size={16} aria-hidden="true" />{$t('knowledge.extraction.reextract.menuLabel')}
				</button>
			{/if}
		{/if}
		<button type="button" role="menuitem" class="menu-item" onclick={() => {
			selecting = true;
			selectedIds = new Set(selectedIds).add(document.id);
			closeRowMenu();
		}}><SquareCheck size={16} aria-hidden="true" />{$t('knowledge.select')}</button>
		<div class="menu-sep" role="separator"></div>
		<button type="button" role="menuitem" class="menu-item menu-item--danger" onclick={() => { onDelete?.(document.id); closeRowMenu(); }}>
			<Trash2 size={16} aria-hidden="true" />{$t('common.delete')}
		</button>
	{:else}
		<button type="button" role="menuitem" class="menu-item" onclick={() => (rowMenu = {...menu, panel: 'actions'})}>
			{$t('knowledge.menuBack')}
		</button>
		{#if menu.panel === 'download'}
			<div data-testid="artifact-row-download-menu">
				{#each EXPORT_ARTIFACT_DOCUMENT_FORMATS as format (format)}
					<button type="button" role="menuitem" class="menu-item" data-testid={`artifact-row-download-${format}`}
						onclick={(event) => void chooseDownloadFormat(event, document, format)}>
						{$t(`artifacts.document.export.${format}`)}
					</button>
				{/each}
			</div>
		{:else}
			<div data-testid="extraction-reextract-menu">
				{#if !tiers || tiers.kind === 'loading'}
					<p class="menu-label">{$t('knowledge.extraction.reextract.loading')}</p>
				{:else if tiers.kind === 'error'}
					<p class="menu-label">{$t('knowledge.extraction.reextract.failed')}</p>
				{:else}
					{@const ordered = orderedReextractTiers(tiers.tiers)}
					{#if ordered.length === 0}<p class="menu-label">{$t('knowledge.extraction.reextract.empty')}</p>{/if}
					{#each ordered as tier (tier)}
						<button type="button" role="menuitem" class="menu-item" data-testid={`extraction-reextract-tier-${tier}`}
							disabled={extractionActionIds.has(id) || isReextractTierDisabled(document, tier)}
							aria-current={document.extractionTier === tier ? "true" : undefined}
							onclick={(event) => void chooseReextractTier(event, document, tier)}>
							{$t(REEXTRACT_TIER_KEYS[tier as keyof typeof REEXTRACT_TIER_KEYS])}
							{#if document.extractionTier === tier}<span>{$t('knowledge.extraction.reextract.current')}</span>{/if}
						</button>
					{/each}
				{/if}
			</div>
		{/if}
	{/if}
{/snippet}

<div
	class="documents-list-wrapper" data-kit
	bind:this={documentsPane}
	class:drag-over={isDragOver}
	role="region"
	aria-label={$t('knowledge.documents')}
	ondragenter={handleDragEnter}
	ondragleave={handleDragLeave}
	ondragover={handleDragOver}
	ondrop={handleDrop}
>
	<!-- Extraction status, spoken once per real change. A badge that swaps
	     "Reading" for "Ready" is invisible to a screen reader otherwise. -->
	<div
		class="sr-only"
		role="status"
		aria-live="polite"
		data-testid="documents-extraction-announcer"
	>
		{extractionAnnouncement}
	</div>

	<!-- Drop zone overlay - desktop only -->
	{#if isDragOver}
		<div class="drop-zone-overlay" data-testid="drop-zone-overlay">
			<div class="drop-zone-content">
				<div class="drop-zone-icon">
					<Upload size={18} strokeWidth={1.5} aria-hidden="true" />
				</div>
				<p class="drop-zone-text">{$t('knowledge.dropFiles', { max: $maxFileUploadSizeMb })}</p>
			</div>
		</div>
	{/if}

	<div class="documents-list" aria-busy={loading}>
	{#if onUpload}
		<input
			type="file"
			bind:this={fileInputRef}
			onchange={handleFileSelect}
			accept={acceptedFileTypes}
			multiple
			class="hidden-input"
			aria-hidden="true"
			data-testid="file-input"
		/>
	{/if}
	<div class="list-tools documents-toolbar">
		<div class="search">
			<Search size={16} aria-hidden="true" />
			<input
				id="documents-search-input"
				class="input--bare"
				type="search"
				bind:this={searchInput}
				bind:value={localSearchQuery}
				oninput={handleSearchInput}
				placeholder={$t('knowledge.searchPlaceholder')}
				aria-label={$t('knowledge.searchDocuments')}
				autocomplete="off"
			/>
			<button
				type="button"
				class="btn-icon-bare btn-sm search-clear"
				aria-label={$t('knowledge.clearSearch')}
				onclick={() => {
					localSearchQuery = '';
					handleSearchInput();
					searchInput?.focus();
				}}
			><X size={14} aria-hidden="true" /></button>
		</div>
		<button
			type="button"
			class="btn-secondary"
			bind:this={filterTrigger}
			data-testid="documents-filter"
			aria-haspopup="dialog"
			aria-label={activeFilterCount ? `${$t('knowledge.filter')}, ${$t('knowledge.filterActive', { count: activeFilterCount })}` : $t('knowledge.filter')}
			aria-expanded={filterOpen}
			onclick={() => (filterOpen = !filterOpen)}
		>
			<ListFilter size={16} aria-hidden="true" />
			{$t('knowledge.filter')}
			{#if activeFilterCount > 0}
				<span class="count-badge" aria-hidden="true">{formatCountBadge(activeFilterCount)}</span>
			{/if}
		</button>
		{#if tableOffered}
			<div class="seg" role="group" aria-label={$t('common.view.label')} data-testid="documents-density">
				<button type="button" class="seg-option density-option" aria-pressed={!tableRequested} onclick={() => (tableRequested = false)}>
					<LayoutList size={14} aria-hidden="true" /><span>{$t('knowledge.list')}</span>
				</button>
				<button type="button" class="seg-option density-option" aria-pressed={tableRequested} onclick={() => (tableRequested = true)}>
					<Table size={14} aria-hidden="true" /><span>{$t('knowledge.tableView')}</span>
				</button>
			</div>
		{/if}
		{#if onUpload}
			<button
				type="button"
				id="knowledge-documents-upload"
				class="btn-primary documents-upload"
				aria-label={$t('knowledge.upload')}
				title={$t('knowledge.uploadLimitTooltip', {
					limit: formatByteSize($maxFileUploadSizeBytes, { trimWholeUnits: true }),
				})}
				disabled={isUploading}
				onclick={handleUploadClick}
			>
				{#if isUploading}<Spinner size={16} />{:else}<Upload size={16} aria-hidden="true" />{/if}
				<span class="documents-upload-label">{$t('knowledge.upload')}</span>
			</button>
		{/if}
	</div>
	<Menu variant="popover" class="popover--md" open={filterOpen} trigger={filterTrigger} label={$t('knowledge.filter')} onClose={() => (filterOpen = false)} align="end">
		<p class="popover-title">{$t('knowledge.filter')}</p>
		<p class="menu-label">{$t('knowledge.filterKind')}</p>
		<div class="filter-options">
			{#each DOCUMENT_TYPE_FILTER_ORDER as kind (kind)}
					{@const count = countsByKind?.[kind] ?? 0}
					<label class="check">
						<input type="checkbox" class="checkbox"
							aria-label={$t('knowledge.documents.filter.optionA11y', { label: $t(kindLabelKey(kind)), count })}
							checked={typeFilters.includes(kind)} onchange={() => toggleKind(kind)} data-testid="documents-filter-option-{kind}" />
						<span class="grow">{$t(kindLabelKey(kind))}</span>
						<span class="count-badge count-badge--inline" aria-hidden="true">{formatCountBadge(count)}</span>
					</label>
			{/each}
		</div>
		{#if typeFilters.includes('uploaded') && visibleFileFamilies.length > 0}
			<p class="menu-label" id="documents-file-family-label">{$t('knowledge.documents.fileFamily.groupLabel')}</p>
			<div class="filter-options" role="group" aria-labelledby="documents-file-family-label" data-testid="documents-file-family-options">
				<label class="check">
					<input type="radio" class="radio" name="documents-file-family" checked={!fileFamilyFilter} onchange={() => onFileFamilyFilterChange?.(null)} data-testid="documents-file-family-option-all" />
					<span class="grow">{$t('knowledge.documents.fileFamily.all')}</span>
					<span class="count-badge count-badge--inline">{formatCountBadge(countsByKind?.uploaded ?? 0)}</span>
				</label>
				{#each visibleFileFamilies as family (family)}
					<label class="check">
						<input type="radio" class="radio" name="documents-file-family" checked={fileFamilyFilter === family} onchange={() => onFileFamilyFilterChange?.(family)} data-testid="documents-file-family-option-{family}" />
						<span class="grow">{$t(fileFamilyLabelKey(family))}</span>
						<span class="count-badge count-badge--inline">{formatCountBadge(countsByFileFamily?.[family] ?? 0)}</span>
					</label>
				{/each}
			</div>
		{/if}
		<div class="menu-sep" aria-hidden="true"></div>
		<label class="check">
			<input type="checkbox" class="checkbox" checked={projectOnly} onchange={() => onProjectOnlyChange?.(!projectOnly)} />
			<span>{$t('knowledge.projectOnly')}</span>
		</label>
		<p class="menu-label">{$t('knowledge.sortBy')}</p>
		<div class="filter-options">
			{#each sortKeys as key (key)}
				{#each sortDirections[key] as direction (direction)}
					<label class="check">
						<input type="radio" class="radio" name="documents-sort" checked={activeSortKey === key && activeSortDirection === direction} onchange={() => setSort(key, direction)} />
						<span>{$t(`knowledge.sort.${key}.${direction}`)}</span>
					</label>
				{/each}
			{/each}
		</div>
		<div class="filter-actions flex justify-end gap-2">
			{#if activeFilterCount > 0}
				<button type="button" class="btn-ghost" onclick={onClearFilters}>{$t('knowledge.clearFilters')}</button>
			{/if}
			<button type="button" class="btn-primary" onclick={() => { filterOpen = false; filterTrigger?.focus(); }}>{$t('knowledge.filterDone')}</button>
		</div>
	</Menu>

	{#if activeFilterCount > 0}
		<div class="flex flex-wrap gap-2">
			{#each typeFilters as kind (kind)}
				<button type="button" class="chip" aria-label={$t('knowledge.removeFilter', { filter: $t(kindLabelKey(kind)) })} onclick={() => toggleKind(kind)}>
					<span class="chip-label">{$t(kindLabelKey(kind))}</span><X size={14} aria-hidden="true" />
				</button>
			{/each}
			{#if fileFamilyFilter}
				<button type="button" class="chip" aria-label={$t('knowledge.removeFilter', { filter: $t(fileFamilyLabelKey(fileFamilyFilter)) })} onclick={() => onFileFamilyFilterChange?.(null)}>
					<span class="chip-label">{$t(fileFamilyLabelKey(fileFamilyFilter))}</span><X size={14} aria-hidden="true" />
				</button>
			{/if}
			{#if projectOnly}
				<button type="button" class="chip" aria-label={$t('knowledge.removeFilter', { filter: $t('knowledge.projectOnly') })} onclick={() => onProjectOnlyChange?.(false)}>
					<span class="chip-label">{$t('knowledge.inAProject')}</span><X size={14} aria-hidden="true" />
				</button>
			{/if}
			{#if activeSortKey !== 'date' || activeSortDirection !== 'desc'}
				{@const sortLabel = $t(`knowledge.sort.${activeSortKey}.${activeSortDirection}`)}
				<button type="button" class="chip" aria-label={$t('knowledge.removeFilter', { filter: sortLabel })} onclick={() => setSort('date', 'desc')}>
					<span class="chip-label">{sortLabel}</span><X size={14} aria-hidden="true" />
				</button>
			{/if}
		</div>
	{/if}
	{#if gridOffered}
		<div class="flex justify-end"><ListGridToggle view={picturesView} onChange={choosePicturesView} testIdPrefix="documents-view" /></div>
	{/if}
	{#if displayDocuments.length === 0}
		<div class="empty empty--compact" data-kit>
			<span class="empty-icon"><FileText size={20} aria-hidden="true" /></span>
			<p class="empty-title">{showInitialEmptyState
				? $t('knowledge.noDocuments')
				: hasResultFilters
					? $t('knowledge.noDocumentsMatch')
					: $t('knowledge.noDocumentsAvailable')}</p>
			{#if showInitialEmptyState}
				<p class="empty-text">{$t('knowledge.uploadOrGenerateHint')}</p>
			{:else if hasResultFilters}
				<p class="empty-text">{$t('knowledge.noDocumentsMatchHint')}</p>
			{/if}
		</div>
	{:else}
		{#if shownView === 'grid'}
			<div class="documents-grid-wrap">
				<ItemGrid
					tiles={gridTiles}
					testId="documents-grid"
					onOpen={(id) => openDocumentById(id)}
					onPreviewIntent={(id) => {
						const document = documentById(id);
						if (document) handleDocumentPreviewIntent(document);
					}}
				/>
			</div>
		{:else if shownView === 'table'}
			<div class="table-wrap table-wrap--framed" data-kit>
				<table class="table table--fixed table--compact" aria-label={$t('knowledge.documents')}>
					<colgroup>
						{#if selecting}<col style="--w: 50px" />{/if}
						<col />
						<col style="--w: 19%" />
						<col style="--w: 24%" />
						<col style="--w: 13%" />
						<col style="--w: 50px" />
					</colgroup>
					<thead data-testid="documents-table-head">
						<tr>
							{#if selecting}
								<th scope="col">
									<label class="list-check">
										<input type="checkbox" class="checkbox" checked={isAllSelected} indeterminate={isIndeterminate}
											onchange={toggleSelectAll} aria-label={$t('knowledge.selectAll')} />
									</label>
								</th>
							{/if}
							{#each tableColumns as column (column)}
								{@const SortIcon = activeSortKey !== column ? ArrowDownUp : activeSortDirection === 'asc' ? ArrowUp : ArrowDown}
								<th scope="col" aria-sort={getAriaSort(column)} class:table-num={column === 'size'}>
									<button type="button" class="table-sort" onclick={() => toggleSort(column)}>
										{$t(`knowledge.${column}`)} <SortIcon size={14} aria-hidden="true" />
									</button>
								</th>
							{/each}
							<th scope="col"><span class="sr-only">{$t('knowledge.actions')}</span></th>
						</tr>
					</thead>
					<tbody>
						{#each paginatedDocuments as document (document.id)}
							<tr class="document-row" data-document-kind={document.kind} data-document-origin={document.documentOrigin ?? (document.type === 'generated_output' ? 'generated' : undefined)} class:is-selected={selectedIds.has(document.id)}>
								{#if selecting}<td>{@render selectDocument(document)}</td>{/if}
								<td>{@render documentMain(document)}</td>
								<td class="document-cell" title={documentTypeLabel(document)}>{documentTypeLabel(document)}</td>
								<td class="document-cell" title={formatMediumDateTime(document.createdAt)}>{formatMediumDateTime(document.createdAt)}</td>
								<td class="table-num document-cell">{sizeLabel(document)}</td>
								<td>{@render moreDocument(document)}</td>
							</tr>
							{#if expandedAiVersions.has(document.id)}
								<tr><td colspan={selecting ? 6 : 5}>{@render readPanel(document)}</td></tr>
							{/if}
						{/each}
					</tbody>
				</table>
			</div>
		{:else}
			{#each documentGroups as group (group.label)}
				<section aria-label={group.label || $t('knowledge.documents')}>
					{#if group.label}
						<div class="section-head section-head--inset">
							<h3 class="section-title">{group.label}</h3>
							<span class="section-count">{formatCountBadge(group.documents.length)}</span>
						</div>
					{/if}
					<ul class="list document-rows" data-kit>
						{#each group.documents as document (document.id)}
							<li class="document-row" data-document-kind={document.kind} data-document-origin={document.documentOrigin ?? (document.type === 'generated_output' ? 'generated' : undefined)}
								in:rowReveal={{duration: currentPage > startPage ? MOTION_DURATION.standard : 0, easing: MOTION_EASE.out}}>
								<div class="list-row" class:list-row--pick={selecting} class:is-selected={selectedIds.has(document.id)}>
									{#if selecting}{@render selectDocument(document)}{/if}
									<div class="document-info">{@render documentMain(document)}</div>
									<div class="list-trail">{@render moreDocument(document)}</div>
								</div>
								{#if expandedAiVersions.has(document.id)}{@render readPanel(document)}{/if}
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		{/if}

		{#if rowMenu}
			{@const item = documentById(rowMenu?.id)}
			{#if item}
				{#key rowMenu.panel}
					<Menu open trigger={rowMenu.trigger} label={$t('knowledge.rowMenu', {name: item.name})} onClose={closeRowMenu} align="end">
						{@render rowActions(item, rowMenu)}
					</Menu>
				{/key}
			{/if}
		{/if}

		<div class="toolbar toolbar--dock selection-dock" data-kit role="toolbar"
			aria-label={$t('knowledge.bulkActionsLabel')} hidden={!selecting || shownView === 'grid'}>
			<button type="button" class="btn-icon-bare" aria-label={$t('knowledge.doneSelecting')} onclick={endSelection}>
				<X size={18} aria-hidden="true" />
			</button>
			<span class="toolbar-count" aria-live="polite">{$t('knowledge.selectedCount', {count: new Intl.NumberFormat($uiLanguage).format(selectedCount)})}</span>
			<button type="button" class="btn-ghost" data-testid="bulk-select-all" onclick={toggleSelectAll} aria-pressed={isAllSelected}
				disabled={paginatedDocuments.length === 0}>
				{$t('knowledge.selectAllCounted', {count: paginatedDocuments.length})}
			</button>
			<button type="button" class="btn-danger selection-delete" onclick={handleBulkDelete} disabled={!onBulkDelete || selectedCount === 0}
				aria-label={$t('knowledge.deleteSelected')}>
				<Trash2 size={16} aria-hidden="true" /><span>{$t('knowledge.deleteSelected')}</span>
			</button>
		</div>

		{#if startPage > 1 || currentPage < totalPages}
			<div class="list-more">
				{#if startPage > 1}
					<button type="button" class="btn-ghost btn-sm" disabled={loading} onclick={() => onPageChange?.(startPage - 1)}>
						{$t('knowledge.earlierResults')}
					</button>
				{/if}
				{#if currentPage < totalPages}
				<button type="button" class="btn-ghost btn-sm" disabled={loading} onclick={() => onPageChange?.(currentPage + 1)}>
					{#if loading}<Spinner size={16} />{/if}
					{$t('knowledge.showMore')}
					<span class="list-more-count">{$t('knowledge.showMoreRemaining', { count: new Intl.NumberFormat($uiLanguage).format(displayDocumentCount - currentPage * paginationLimit) })}</span>
				</button>
				{/if}
			</div>
		{/if}
	{/if}
</div>
</div>

<style>
	/* Announced, never drawn: the visible verdict already gives this status. */
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.documents-list-wrapper {
		/* Every card on this tab — table, bulk bar, drop
		   overlay — is drawn at one radius rather than at four hand-typed
		   values that drifted apart (1rem, 1.2rem, --radius-md). */
		--knowledge-card-radius: 1rem;
		/* Portaled menus stay fixed to the viewport while the pane reflows. */
		container: knowledge-documents / inline-size;
		width: 100%;
		min-width: 0;
		position: relative;
		display: flex;
		flex-direction: column;
		min-height: 200px;
	}

	/* Drop zone overlay - desktop only */
	.drop-zone-overlay {
		display: none;
		position: absolute;
		inset: 0;
		margin: 0;
		z-index: var(--z-dialog);
		background: color-mix(in srgb, var(--surface-elevated) 95%, transparent);
		border: 2px dashed
			color-mix(in srgb, var(--accent) 55%, var(--border-default) 45%);
		border-radius: var(--knowledge-card-radius);
		backdrop-filter: blur(4px);
	}

	@media (min-width: 768px) {
		.drop-zone-overlay {
			display: flex;
			align-items: center;
			justify-content: center;
		}
	}

	.drop-zone-content {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-md);
		padding: var(--space-xl);
	}

	.drop-zone-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 48px;
		height: 48px;
		border-radius: var(--radius-full);
		background: color-mix(in srgb, var(--accent) 15%, transparent);
		color: var(--accent);
	}

	.drop-zone-text {
		font-size: 1rem;
		font-weight: 500;
		color: var(--text-primary);
		margin: 0;
	}

	.documents-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-md);
	}

	.documents-toolbar {
		flex-wrap: nowrap;
	}

	.documents-upload {
		min-width: var(--control-h);
	}

	.filter-actions {
		margin-top: var(--space-sm);
	}

	.documents-toolbar > :global(.search) {
		flex-basis: 140px;
	}

	@container knowledge-documents (max-width: 39.99rem) {
		.documents-upload-label {
			display: none;
		}
	}

	@media (max-width: 639px) {
		.filter-options {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			column-gap: var(--space-sm);
		}
	}

	.hidden-input {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.status-badge {
		display: inline-flex;
		align-items: center;
		min-height: 1.35rem;
		padding: 0.125rem 0.375rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-default);
		color: var(--text-muted);
		font-size: 0.6875rem;
		font-weight: 500;
		line-height: 1;
		white-space: nowrap;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}

	/* Extraction warnings may wrap in a narrow pane. */
	.extraction-badge {
		display: inline-flex;
		align-items: flex-start;
		gap: 0.3rem;
		max-width: 100%;
		min-height: 1.35rem;
		padding: 0.125rem 0.375rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-default);
		color: var(--text-muted);
		font-size: 0.6875rem;
		font-weight: 500;
		line-height: 1.3;
		white-space: normal;
		overflow-wrap: break-word;
		text-transform: uppercase;
		letter-spacing: 0.05em;
	}

	.extraction-badge.is-failed {
		border-color: var(--color-danger, var(--border-default));
		color: var(--color-danger, var(--text-muted));
	}

	.extraction-badge.is-canceled {
		border-style: dashed;
	}

	.extraction-detail,
	.extraction-attempt {
		display: block;
		margin-top: 0.2rem;
		color: var(--text-muted);
		font-size: 0.6875rem;
		line-height: 1.3;
		/* The failure sentence is the useful half of this cell — let it wrap
		   rather than truncating the reason a user is about to act on. */
		white-space: normal;
	}

	.extraction-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
		margin-top: 0.25rem;
	}

	.extraction-action {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		padding: 0.125rem 0.35rem;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-default);
		background: var(--surface-page);
		color: var(--text-primary);
		font-size: 0.6875rem;
		line-height: 1.4;
		cursor: pointer;
	}

	.extraction-action:hover:not(:disabled) {
		background: var(--surface-elevated);
	}

	.extraction-action:disabled {
		opacity: 0.55;
		cursor: default;
	}

	.ai-version-panel {
		display: flex;
		max-height: 320px;
		flex-direction: column;
		gap: var(--space-md);
		overflow-y: auto;
		font-size: 0.8125rem;
		color: var(--text-secondary);
	}

	.ai-version-label {
		margin: 0;
		font-size: 0.75rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.05em;
		color: var(--accent);
	}

	.ai-version-explainer {
		margin: 0;
		font-size: 0.75rem;
		line-height: 1.45;
		color: var(--text-muted);
	}

	.ai-version-content {
		margin: 0;
		padding: var(--space-md);
		overflow-x: auto;
		white-space: pre-wrap;
		word-break: break-word;
		overflow-wrap: break-word;
		border: 1px solid var(--border-subtle);
		border-radius: var(--radius-sm);
		background: var(--surface-elevated);
		color: var(--text-primary);
		font-family: var(--font-mono);
		font-size: 0.8125rem;
		line-height: 1.55;
	}

	.ai-version-loading {
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		font-size: 0.8125rem;
		color: var(--text-muted);
	}

	.ai-version-error {
		font-size: 0.8125rem;
		color: var(--danger);
	}

	.ai-version-empty {
		font-size: 0.8125rem;
		color: var(--text-muted);
		font-style: italic;
	}

	/* Checkbox styles */
	.documents-grid-wrap {
		padding: var(--space-md) 0;
	}
	.document-rows {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.document-rows > .document-row + .document-row {
		border-top: 1px solid var(--border-subtle);
	}
	.document-rows > .document-row > .list-row {
		padding-inline: var(--space-sm);
	}
	.density-option {
		display: inline-flex;
		align-items: center;
		gap: var(--space-xs);
	}
	.document-rows .document-info {
		padding-block: 4px;
	}
	.table td:has(.document-more), .table th:last-child {
		padding-inline: 3px;
	}
	.document-lead[data-file-category="spreadsheet"] {
		color: var(--success-text);
	}
	.documents-toolbar > :global(.search) {
		min-width: 0;
	}

	.document-info {
		flex: 1;
		min-width: 0;
	}
	.document-open {
		width: 100%;
		padding: 0;
		text-align: start;
	}
	.document-more {
		flex: none;
	}
	.document-open:disabled {
		cursor: default;
	}
	.document-title {
		hyphens: auto;
		overflow-wrap: anywhere;
	}
	.document-facts {
		min-height: 0;
	}
	.document-verdict-actions:empty {
		display: none;
	}
	.document-facts > span + span::before {
		content: "·";
		padding-inline: var(--space-xs);
	}
	.document-lead {
		flex: none;
	}
	.document-lead[data-file-category="pdf"] {
		color: var(--danger);
	}
	.document-lead[data-file-category="document"] {
		color: var(--info);
	}
	.project-link-token {
		display: inline-flex;
		align-items: center;
		gap: 3px;
	}
	.document-cell {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.document-row.is-selected {
		background: var(--surface-hover);
	}
	.selection-dock {
		width: fit-content;
		max-width: 100%;
		align-self: center;
	}
	.selection-delete {
		margin-inline-start: auto;
	}
	.ai-version-panel {
		padding: var(--space-md);
	}
	.historical-badge {
		color: var(--text-muted);
		font-size: var(--text-xs);
	}
	@media (pointer: coarse) {
		.list-check, .document-more {
			min-width: 44px;
			min-height: 44px;
		}
	}
	@container knowledge-documents (max-width: 420px) {
		.selection-delete span {
			display: none;
		}
	}
</style>
