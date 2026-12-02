<script lang="ts">
import { onDestroy, untrack } from "svelte";
import { Brain, FileText } from "@lucide/svelte";
import { goto, invalidateAll, preloadData } from "$app/navigation";
import { ApiError } from "$lib/client/api/http";
import { browser } from "$app/environment";
import { page as kitPage } from "$app/state";
import {
	cancelExtraction,
	deleteKnowledgeArtifact,
	fetchProjectKnowledgeLinks,
	fetchReextractTiers,
	reextractDocument,
	retryExtraction,
	uploadKnowledgeAttachment,
	uploadRefusalFromError,
} from "$lib/client/api/knowledge";
import {
	downloadAppAsHtml,
	type ExportArtifactDocumentFormat,
	exportArtifactDocument,
} from "$lib/client/api/artifacts";
import {
	downloadProducedFile,
	startAuthenticatedDownload,
} from "$lib/client/downloads";
import {
	exportFailureKey,
	exportFailureOf,
} from "$lib/components/artifacts/document/download-failures";
import { buildChatSourceMessageHref } from "$lib/client/document-workspace-navigation";
import ConfirmDialog from "$lib/components/ui/ConfirmDialog.svelte";
import SectionIndex from "$lib/components/ui/SectionIndex.svelte";
import SectionLayout from "$lib/components/ui/SectionLayout.svelte";
import {
	sectionFromHash,
	type SectionIndexItem,
} from "$lib/components/ui/section-index";
import { t } from "$lib/i18n";
import { showToast } from "$lib/stores/toast";

import KnowledgeMemoryView from "./_components/KnowledgeMemoryView.svelte";
import DocumentsList from "./_components/DocumentsList.svelte";
import KnowledgeWorkspaceCoordinatorComponent from "./_components/KnowledgeWorkspaceCoordinator.svelte";
import type {
	KnowledgeDocumentKindFilter,
	KnowledgeLibraryDocumentItem,
} from "$lib/server/services/knowledge";
import type { DocumentWorkspaceItem } from "$lib/server/services/knowledge/types";
import type { DocumentExtractionJobDTO } from "$lib/shared/extraction-status";
import type { FileFamily } from "$lib/shared/file-types";
import { isTerminalExtractionStatus } from "$lib/shared/extraction-status";
import { createExtractionPoller } from "$lib/client/extraction-poll";
import { toWorkspaceDocument } from "./_helpers";
import {
	type DocumentTypeFilter,
	parseFileFamilyFilter,
	parseKnowledgeKindFilters,
} from "./_components/documents-table";
import type { Snapshot } from "@sveltejs/kit";
import { readMemoryLink } from "./_components/memory-link";
import type { MemoryVisit } from "./_components/memory-visit";
import type { PageProps } from "./$types";

type KnowledgeDocumentItem = KnowledgeLibraryDocumentItem;

type DocumentSortKey = "name" | "size" | "type" | "date";
type SortDirection = "asc" | "desc";
type KnowledgeWorkspaceCoordinator = KnowledgeWorkspaceCoordinatorComponent;
type KnowledgeTab = "memory" | "documents";

let { data }: PageProps = $props();
const getData = () => data;
const initialLibrary = getData().library;
const initialDocuments: KnowledgeDocumentItem[] =
	initialLibrary?.documents ?? [];

let memoryVisited = $state(false);
let memoryView: KnowledgeMemoryView | undefined = $state();
// A link from Workspace Search (`?tab=memory&memoryScope=…&memoryEntry=…`): the
// view reads it once when it mounts, so the first link is passed as its props;
// one that arrives later goes to the view that is showing, through `openLink`.
const arrivalLink = readMemoryLink(kitPage.url);
let memoryLink = $state(arrivalLink);
let appliedMemoryLink = arrivalLink;
let pendingMemoryRestore: MemoryVisit | null = null;
export const snapshot: Snapshot<MemoryVisit | null> = {
	capture: () => memoryView?.capture() ?? pendingMemoryRestore,
	restore: (value) => {
		pendingMemoryRestore = value;
		if (value && memoryView) void memoryView.restore(value);
	},
};
$effect(() => {
	if (memoryView && pendingMemoryRestore) {
		const restore = pendingMemoryRestore;
		pendingMemoryRestore = null;
		void memoryView.restore(restore);
	}
});
let activeTab = $state<KnowledgeTab>(
	getKnowledgeTabFromUrl(kitPage.url, false),
);
let documents = $state<KnowledgeDocumentItem[]>(initialDocuments);
let deletingArtifactIds = $state(new Set<string>());
function reportDocumentFailure(message: string, retry?: () => unknown) {
	showToast({
		type: "error",
		message,
		actionLabel: retry ? $t("common.tryAgain") : undefined,
		onAction: retry
			? () => {
					void retry();
				}
			: undefined,
		duration: retry ? 8000 : undefined,
	});
}

/**
 * Which projects know each visible document (Slice E), asked once for the
 * whole page of rows through the browser API rather than once per row. Keyed
 * by `displayArtifactId`, the id a link is stored against.
 *
 * A cosmetic badge on a table is not a reason to interrupt the reader: a
 * failed read keeps the last answer, and a document no project knows has no
 * key, so its row simply draws no token.
 */
let linkedProjectsByArtifactId = $state<Record<string, string[]>>({});
let linkedProjectsRequest = 0;

async function loadLinkedProjects(artifactIds: string[]): Promise<void> {
	const request = ++linkedProjectsRequest;
	if (artifactIds.length === 0) {
		linkedProjectsByArtifactId = {};
		return;
	}
	try {
		const links: Record<string, string[]> = {};
		for (let start = 0; start < artifactIds.length; start += 200) {
			const batch = await fetchProjectKnowledgeLinks(
				artifactIds.slice(start, start + 200),
			);
			if (request !== linkedProjectsRequest) return;
			Object.assign(links, batch);
		}
		linkedProjectsByArtifactId = links;
	} catch {
		// Left as it was.
	}
}

// Re-asked whenever the rows change — a page, a search, a finished extraction
// that reloaded the library — because the answer is about *these* documents.
$effect(() => {
	const artifactIds = documents.map((document) => document.displayArtifactId);
	void loadLinkedProjects(artifactIds);
});

// True while a server-side documents search/sort/page round-trip is in flight.
let documentsNavigating = $state(false);

let workspaceCoordinator: KnowledgeWorkspaceCoordinator | undefined = $state();
let workspaceOpenRequestSequence = 0;
let workspaceOpenRequest = $state<{
	sequence: number;
	document: DocumentWorkspaceItem;
} | null>(null);

const initialDocumentPaginationLimit =
	initialLibrary?.pagination.pageSize ?? 20;
let documentPaginationLimit = $state(initialDocumentPaginationLimit);
let documentStartPage = $derived(data.library?.startPage ?? 1);
let documentVisibleStartPage = $state(initialLibrary?.windowStartPage ?? 1);
let documentCurrentPage = $state(initialLibrary?.pagination.page ?? 1);
let documentTotalItems = $state(
	initialLibrary?.pagination.totalItems ?? initialDocuments.length,
);
let documentTotalPages = $state(
	initialLibrary?.pagination.totalPages ??
		Math.ceil(initialDocuments.length / initialDocumentPaginationLimit),
);
let documentSearchQuery = $state(initialLibrary?.query ?? "");
let documentSortKey = $state<DocumentSortKey>(
	initialLibrary?.sort.key ?? "date",
);
let documentSortDirection = $state<SortDirection>(
	initialLibrary?.sort.direction ?? "desc",
);
let documentTypeFilters = $state(
	parseKnowledgeKindFilters(kitPage.url.searchParams),
);
let documentProjectOnly = $state(
	kitPage.url.searchParams.get("project") === "1",
);
let documentCountsByKind = $state<
	Record<KnowledgeDocumentKindFilter, number> | undefined
>(initialLibrary?.countsByKind);
let documentFileFamilyFilter = $state<FileFamily | null>(
	getFileFamilyFilterFromUrl(kitPage.url),
);
let documentCountsByFileFamily = $state<Record<FileFamily, number> | undefined>(
	initialLibrary?.countsByFileFamily,
);
let documentDeleteCandidateId = $state<string | null>(null);
let bulkDeleteCandidateIds = $state<string[] | null>(null);
let bulkDeleteSuccessVersion = $state(0);
let personalMemoryCount = $derived(data.memoryCount ?? undefined);
let knowledgeSections = $derived<SectionIndexItem[]>([
	{
		id: "documents",
		label: $t("knowledge.documents"),
		icon: FileText,
		href: `${buildKnowledgeLibraryUrl({ tab: "documents" })}#documents`,
		count: data.library?.totalSearchMatches ?? documentTotalItems,
		testId: "knowledge-section-documents",
		spotlight: "knowledge.library",
	},
	{
		id: "memory",
		label: $t("memory.title"),
		icon: Brain,
		href: "/knowledge?tab=memory#memory",
		count: personalMemoryCount,
		testId: "knowledge-section-memory",
		spotlight: "knowledge.memory",
	},
]);

function getKnowledgeTabFromUrl(url: URL, includeHash = browser): KnowledgeTab {
	const searchParams = url.searchParams;
	const requestedTab = searchParams.get("tab");
	const hasDocumentQuery =
		searchParams.has("q") ||
		searchParams.has("sort") ||
		searchParams.has("dir") ||
		searchParams.has("page") ||
		searchParams.has("pageSize") ||
		searchParams.has("type") ||
		searchParams.has("family") ||
		searchParams.has("project") ||
		searchParams.has("more");
	// The page opens on Documents (friction audit F23, ruling 77): it is what most
	// visits are for, and the Memory Profile is one explicit tab (`?tab=memory`,
	// which the home notice's review link and the Settings link carry) away.
	if (hasDocumentQuery) return "documents";
	if (requestedTab === "memory" || requestedTab === "documents")
		return requestedTab;
	return includeHash &&
		sectionFromHash(url.hash, ["documents", "memory"]) === "memory"
		? "memory"
		: "documents";
}

function getFileFamilyFilterFromUrl(url: URL): FileFamily | null {
	return parseFileFamilyFilter(url.searchParams.get("family"));
}

function syncSearchParam(
	searchParams: URLSearchParams,
	key: string,
	value: string | null,
) {
	if (value) {
		searchParams.set(key, value);
		return;
	}
	searchParams.delete(key);
}

function syncDocumentUrlState(
	searchParams: URLSearchParams,
	params: {
		tab: KnowledgeTab;
		query: string;
		sortKey: DocumentSortKey;
		sortDirection: SortDirection;
		page: number;
		pageSize: number;
		typeFilters: readonly DocumentTypeFilter[];
		projectOnly: boolean;
		startPage: number;
		fileFamilyFilter: FileFamily | null;
	},
) {
	if (params.tab === "memory") {
		searchParams.set("tab", "memory");
		searchParams.delete("q");
		searchParams.delete("sort");
		searchParams.delete("dir");
		searchParams.delete("page");
		searchParams.delete("pageSize");
		searchParams.delete("type");
		searchParams.delete("family");
		searchParams.delete("project");
		searchParams.delete("more");
		return;
	}

	// Documents is the default tab, so its URL carries no `tab` of its own.
	searchParams.delete("tab");
	syncSearchParam(searchParams, "q", params.query.trim() || null);
	syncSearchParam(
		searchParams,
		"sort",
		params.sortKey === "date" ? null : params.sortKey,
	);
	syncSearchParam(
		searchParams,
		"dir",
		params.sortDirection === "desc" ? null : params.sortDirection,
	);
	syncSearchParam(
		searchParams,
		"page",
		params.page > 1 ? String(params.page) : null,
	);
	syncSearchParam(
		searchParams,
		"pageSize",
		params.pageSize !== 20 ? String(params.pageSize) : null,
	);
	searchParams.delete("type");
	for (const type of params.typeFilters) searchParams.append("type", type);
	syncSearchParam(searchParams, "family", params.fileFamilyFilter);
	syncSearchParam(searchParams, "project", params.projectOnly ? "1" : null);
	syncSearchParam(
		searchParams,
		"more",
		params.startPage < params.page ? String(params.startPage) : null,
	);
}

function buildKnowledgeLibraryUrl(params: {
	query?: string;
	sortKey?: DocumentSortKey;
	sortDirection?: SortDirection;
	page?: number;
	tab?: KnowledgeTab;
	typeFilters?: readonly DocumentTypeFilter[];
	projectOnly?: boolean;
	startPage?: number;
	/** `undefined` keeps the current family; `null` explicitly clears it — the
	 *  same "not passed" vs "pass null to clear" distinction `fileFamilyFilter`
	 *  needs everywhere else, since unlike `typeFilter` it has no "all" value
	 *  of its own to pass instead. */
	fileFamilyFilter?: FileFamily | null;
}): string {
	const searchParams = new URLSearchParams(kitPage.url.search);
	const query = params.query ?? documentSearchQuery;
	const sortKey = params.sortKey ?? documentSortKey;
	const sortDirection = params.sortDirection ?? documentSortDirection;
	const page = params.page ?? documentCurrentPage;
	const tab = params.tab ?? activeTab;
	const typeFilters = params.typeFilters ?? documentTypeFilters;
	const projectOnly = params.projectOnly ?? documentProjectOnly;
	const startPage = params.startPage ?? Math.min(documentStartPage, page);
	const fileFamilyFilter =
		params.fileFamilyFilter !== undefined
			? params.fileFamilyFilter
			: documentFileFamilyFilter;

	syncDocumentUrlState(searchParams, {
		tab,
		query,
		sortKey,
		sortDirection,
		page,
		pageSize: documentPaginationLimit,
		typeFilters,
		projectOnly,
		startPage,
		fileFamilyFilter,
	});

	const queryString = searchParams.toString();
	return queryString ? `/knowledge?${queryString}` : "/knowledge";
}

let documentsNavigationId = 0;

async function updateKnowledgeLibraryParams(params: {
	query?: string;
	sortKey?: DocumentSortKey;
	sortDirection?: SortDirection;
	page?: number;
	typeFilters?: readonly DocumentTypeFilter[];
	projectOnly?: boolean;
	startPage?: number;
	fileFamilyFilter?: FileFamily | null;
}) {
	if (!browser) return;
	const navigationId = ++documentsNavigationId;
	documentsNavigating = true;
	try {
		await goto(buildKnowledgeLibraryUrl({ ...params, tab: "documents" }), {
			keepFocus: true,
			noScroll: true,
		});
	} catch {
		if (navigationId === documentsNavigationId) {
			reportDocumentFailure($t("knowledge.loadDocumentsFailed"), () =>
				updateKnowledgeLibraryParams(params),
			);
		}
	} finally {
		if (navigationId === documentsNavigationId) documentsNavigating = false;
	}
}

function handleTabChange(tab: KnowledgeTab) {
	if (getKnowledgeTabFromUrl(kitPage.url) === tab || !browser) return;
	return goto(`${buildKnowledgeLibraryUrl({ tab })}#${tab}`, {
		keepFocus: true,
		noScroll: true,
	});
}

function handlePageSwitcherChange(tab: string) {
	if (tab === "memory" || tab === "documents") return handleTabChange(tab);
}

async function handleDocumentPageChange(page: number) {
	const backwards = page < documentVisibleStartPage;
	const startPage = backwards ? page : documentStartPage;
	await updateKnowledgeLibraryParams({ page, startPage });
	if (backwards && data.library.pagination.page === page) {
		document.getElementById("documents")?.scrollIntoView({ block: "start" });
	}
}

function handleDocumentSearchQueryChange(query: string) {
	documentSearchQuery = query;
	documentCurrentPage = 1;
	void updateKnowledgeLibraryParams({ query, page: 1 });
}

function handleDocumentSortChange(
	sortKey: DocumentSortKey,
	sortDirection: SortDirection,
) {
	documentSortKey = sortKey;
	documentSortDirection = sortDirection;
	documentCurrentPage = 1;
	void updateKnowledgeLibraryParams({ sortKey, sortDirection, page: 1 });
}

function handleDocumentTypeFiltersChange(filters: DocumentTypeFilter[]) {
	documentTypeFilters = filters;
	documentCurrentPage = 1;
	// Outside the Files bucket, a family no longer applies.
	const clearsFamily = !filters.includes("uploaded");
	if (clearsFamily) documentFileFamilyFilter = null;
	void updateKnowledgeLibraryParams({
		typeFilters: filters,
		fileFamilyFilter: clearsFamily ? null : undefined,
		page: 1,
	});
}

function handleDocumentProjectOnlyChange(projectOnly: boolean) {
	documentProjectOnly = projectOnly;
	documentCurrentPage = 1;
	void updateKnowledgeLibraryParams({ projectOnly, page: 1 });
}

function handleClearDocumentFilters() {
	documentTypeFilters = [];
	documentFileFamilyFilter = null;
	documentProjectOnly = false;
	documentSortKey = "date";
	documentSortDirection = "desc";
	documentCurrentPage = 1;
	void updateKnowledgeLibraryParams({
		typeFilters: [],
		fileFamilyFilter: null,
		projectOnly: false,
		sortKey: "date",
		sortDirection: "desc",
		page: 1,
	});
}

function handleDocumentFileFamilyFilterChange(family: FileFamily | null) {
	documentFileFamilyFilter = family;
	documentCurrentPage = 1;
	void updateKnowledgeLibraryParams({ fileFamilyFilter: family, page: 1 });
}

function handleDocumentSelect(document: KnowledgeDocumentItem) {
	workspaceOpenRequest = {
		sequence: ++workspaceOpenRequestSequence,
		document: toWorkspaceDocument(document),
	};
}

function closeWorkspaceDocument(documentId?: string) {
	workspaceCoordinator?.closeDocument?.(documentId);
}

function addDeletingArtifact(id: string) {
	deletingArtifactIds = new Set([...deletingArtifactIds, id]);
}

function removeDeletingArtifact(id: string) {
	const next = new Set(deletingArtifactIds);
	next.delete(id);
	deletingArtifactIds = next;
}

/**
 * A Document's or an App's row Download (friction audit F23): the same export
 * the panel's Download makes (`downloadProducedFile`: make the file, follow the
 * job, hand it to the browser), and the same words when it did not work, in the
 * page's retry toast. The library lists only what the reader's normal chats
 * hold, so the export is read without a conversation scope.
 */
async function handleArtifactDownload(
	document: KnowledgeDocumentItem,
	format: ExportArtifactDocumentFormat | "html",
) {
	const artifactId = document.displayArtifactId;
	const result = await downloadProducedFile(() =>
		format === "html"
			? downloadAppAsHtml(artifactId, null)
			: exportArtifactDocument(artifactId, format, null),
	);
	if (result.ok) return;
	reportDocumentFailure(
		$t(
			exportFailureKey(
				exportFailureOf(result.reason),
				format === "html" ? "app" : "document",
			),
		),
		() => handleArtifactDownload(document, format),
	);
}

async function handleDocumentDownload(documentId: string) {
	if (!browser) return;
	const document = documents.find((candidate) => candidate.id === documentId);
	if (!document) return;
	const artifactId = toWorkspaceDocument(document).artifactId;
	if (!artifactId) return;
	// `window.open(..., "_blank")` sent a NAVIGATION, which an expired session
	// answers with the 303 to /login — so the user got a blank tab showing the
	// login screen where their file should have been, and nothing here noticed.
	// The shared helper confirms the session first and then streams the file
	// straight to disk.
	const started = await startAuthenticatedDownload(
		`/api/knowledge/${artifactId}/download`,
		document.name,
	);
	if (!started)
		reportDocumentFailure($t("knowledge.downloadDocumentFailed"), () =>
			handleDocumentDownload(documentId),
		);
}

async function handleDocumentDelete(documentId: string) {
	if (!documents.some((document) => document.id === documentId)) return;
	documentDeleteCandidateId = documentId;
}

async function handleBulkDocumentDelete(
	documentIds: string[],
): Promise<boolean> {
	if (documentIds.length === 0) return false;
	bulkDeleteCandidateIds = documentIds;
	return false;
}

async function deleteDocumentById(documentId: string): Promise<{
	deletedDocument: KnowledgeDocumentItem | null;
	failureName: string | null;
}> {
	const document = documents.find((candidate) => candidate.id === documentId);
	if (!document) return { deletedDocument: null, failureName: null };

	addDeletingArtifact(documentId);
	try {
		const payload = await deleteKnowledgeArtifact(documentId);
		if (payload.success === false) {
			throw new Error(
				payload.message ??
					payload.error ??
					$t("knowledge.failedRemoveArtifact"),
			);
		}
		return { deletedDocument: document, failureName: null };
	} catch {
		return { deletedDocument: null, failureName: document.name };
	} finally {
		removeDeletingArtifact(documentId);
	}
}

async function executeBulkDocumentDelete(documentIds: string[]) {
	if (documentIds.length === 0) return;

	const failures: { id: string; name: string }[] = [];
	const deletedDocuments: KnowledgeDocumentItem[] = [];

	for (const documentId of documentIds) {
		const result = await deleteDocumentById(documentId);
		if (result.deletedDocument) deletedDocuments.push(result.deletedDocument);
		if (result.failureName)
			failures.push({ id: documentId, name: result.failureName });
	}

	await refreshKnowledgeLibrary();
	for (const deletedDocument of deletedDocuments) {
		closeWorkspaceDocument(toWorkspaceDocument(deletedDocument).id);
	}

	if (failures.length > 0) {
		reportDocumentFailure(
			$t("knowledge.deleteDocumentsFailed", {
				names: failures
					.slice(0, 3)
					.map((failure) => failure.name)
					.join(", "),
			}),
			() => executeBulkDocumentDelete(failures.map((failure) => failure.id)),
		);
	}
	bulkDeleteSuccessVersion += 1;
}

async function jumpToWorkspaceSource(document: DocumentWorkspaceItem) {
	if (!(document.originConversationId && document.originAssistantMessageId)) {
		return;
	}

	await goto(
		buildChatSourceMessageHref({
			conversationId: document.originConversationId,
			assistantMessageId: document.originAssistantMessageId,
		}),
	);
}

// The batch summary above the per-file reasons. Every per-file reason already
// comes back translated (`uploadRefusalFromError` → `$t`); the sentence that
// wrapped them was built here from template literals and an inline English `s`
// plural, so a Hungarian user read their own reasons inside an English frame.
function formatUploadFailures(files: File[], failures: string[]): string {
	const details = failures.slice(0, 3).join(" ");
	const remaining =
		failures.length > 3
			? ` ${$t("knowledge.uploadFailuresMore", { count: failures.length - 3 })}`
			: "";
	const allFailed = failures.length === files.length;
	return (
		$t(
			allFailed
				? "knowledge.uploadFailuresAll"
				: "knowledge.uploadFailuresSome",
			{ count: allFailed ? files.length : failures.length, details },
		) + remaining
	);
}

async function handleDocumentsUpload(files: File[]) {
	if (files.length === 0) return;

	const failures: string[] = [];
	const retryFiles: File[] = [];

	for (const file of files) {
		try {
			await uploadKnowledgeAttachment(file, null);
		} catch (error) {
			// A refused type answers with an i18n key; the `error` string beside
			// it is English whatever the user's language is.
			const refusal = uploadRefusalFromError(error, file);
			const reason = refusal
				? $t(refusal.key, refusal.params)
				: $t("knowledge.uploadFailedFallback");
			if (!refusal) retryFiles.push(file);
			failures.push(`${file.name}: ${reason}`);
		}
	}

	await refreshKnowledgeLibrary();

	if (failures.length > 0) {
		reportDocumentFailure(
			formatUploadFailures(files, failures),
			retryFiles.length ? () => handleDocumentsUpload(retryFiles) : undefined,
		);
	}
}

function isDeletingArtifact(id: string): boolean {
	return deletingArtifactIds.has(id);
}

async function refreshKnowledgeLibrary() {
	try {
		await invalidateAll();
	} catch {
		reportDocumentFailure(
			$t("knowledge.loadDocumentsFailed"),
			refreshKnowledgeLibrary,
		);
	}
}

// --- Extraction ledger -----------------------------------------------------
//
// The Status column is only as honest as its last poll. This mounts the one
// shared poller (`$lib/client/extraction-poll`) rather than a second one of
// its own, so the composer, the landing page and this list are one poll storm
// at worst. Arming is derived from the rows: a library of finished documents
// asks for nothing, and the poller disarms itself the moment the last tracked
// job settles.

const hasPendingExtraction = $derived(
	documents.some(
		(document) =>
			document.extraction !== undefined &&
			!isTerminalExtractionStatus(document.extraction.status),
	),
);

/**
 * Only the rows that still owe an answer, and only while the Documents tab is
 * the one on screen. An empty list is how the poller learns to disarm.
 */
function pendingExtractionArtifactIds(): string[] {
	if (activeTab !== "documents") return [];
	return documents
		.filter(
			(document) =>
				document.extraction !== undefined &&
				!isTerminalExtractionStatus(document.extraction.status),
		)
		.map((document) => document.displayArtifactId);
}

function applyExtractionJobs(jobs: DocumentExtractionJobDTO[]): void {
	const byArtifactId = new Map(
		jobs
			.filter((job) => job.sourceArtifactId !== null)
			.map((job) => [job.sourceArtifactId as string, job]),
	);
	if (byArtifactId.size === 0) return;

	let succeededSomething = false;
	documents = documents.map((document) => {
		const job = byArtifactId.get(document.displayArtifactId);
		if (!job) return document;
		if (
			document.extraction?.status !== "succeeded" &&
			job.status === "succeeded"
		) {
			succeededSomething = true;
		}
		return { ...document, extraction: job };
	});

	// A finished extraction changes more than the badge: the normalised
	// artifact now exists, so "What AI sees" and the workspace become real.
	// Only the server load knows those, hence exactly one reload per batch
	// that settled rather than one per poll.
	if (succeededSomething) {
		void refreshKnowledgeLibrary();
	}
}

const extractionPoller = createExtractionPoller({
	getArtifactIds: pendingExtractionArtifactIds,
	onJobs: applyExtractionJobs,
	onError: (error) => {
		console.warn("[KNOWLEDGE] Extraction status poll failed", error);
	},
});

// Re-evaluate arming whenever the tracked set could have changed. `sync()` is
// cheap and idempotent — it leaves an already-armed timer alone precisely so
// that a page re-rendering on every poll cannot postpone the next one.
$effect(() => {
	void hasPendingExtraction;
	void activeTab;
	if (browser) extractionPoller.sync();
});

// Teardown only. Deliberately a second effect with no reactive reads: the
// poller's `stop()` is permanent, so putting it in the cleanup of the effect
// above would kill it on the first re-render rather than on unmount.
$effect(() => () => extractionPoller.stop());

async function handleExtractionRetry(artifactId: string) {
	try {
		const job = await retryExtraction(artifactId);
		applyExtractionJobs([job]);
		// The poller did not fetch this one, so tell it the job exists or it
		// will not count the row as unsettled and will stay disarmed.
		extractionPoller.observe(job);
		extractionPoller.sync();
	} catch (error) {
		reportDocumentFailure($t("knowledge.extraction.actionFailed"), () =>
			handleExtractionRetry(artifactId),
		);
		console.warn("[KNOWLEDGE] Extraction retry failed", error);
	}
}

/**
 * "Read this one again, better." The ledger row goes back to `queued` and the
 * poller picks the document up exactly as it does after a Retry; the normalized
 * artifact keeps its id, so nothing that references it dangles while the new
 * parse runs.
 */
function reextractErrorMessage(error: unknown): string {
	const code = error instanceof ApiError ? error.code : null;
	if (code === "tier_unavailable") {
		return $t("knowledge.extraction.error.tier_unavailable");
	}
	if (code === "tier_not_higher") {
		return $t("knowledge.extraction.reextract.error.tier_not_higher");
	}
	if (code === "reextract_limit") {
		return $t("knowledge.extraction.reextract.error.reextract_limit");
	}
	return $t("knowledge.extraction.reextract.failed");
}

async function handleReextract(artifactId: string, tier: string) {
	try {
		const job = await reextractDocument(artifactId, tier);
		applyExtractionJobs([job]);
		extractionPoller.observe(job);
		extractionPoller.sync();
	} catch (error) {
		// The endpoint's refusals reuse the extraction taxonomy, so a tier that
		// vanished between opening the menu and pressing it reads as "that
		// quality is not available" rather than as a generic failure. The two
		// refusals the SERVER owns — "that is not an upgrade" and "you already
		// have too many of these running" — say so in their own words, because
		// both are recoverable by doing something different rather than by
		// trying again.
		const message = reextractErrorMessage(error);
		reportDocumentFailure(
			message,
			message === $t("knowledge.extraction.reextract.failed")
				? () => handleReextract(artifactId, tier)
				: undefined,
		);
		console.warn("[KNOWLEDGE] Re-extraction failed", error);
	}
}

async function handleExtractionCancel(artifactId: string) {
	try {
		const job = await cancelExtraction(artifactId);
		applyExtractionJobs([job]);
		extractionPoller.observe(job);
		extractionPoller.sync();
	} catch (error) {
		reportDocumentFailure($t("knowledge.extraction.actionFailed"), () =>
			handleExtractionCancel(artifactId),
		);
		console.warn("[KNOWLEDGE] Extraction cancel failed", error);
	}
}

async function executeRemoveArtifact(id: string) {
	if (isDeletingArtifact(id)) return;

	const deletedDocument =
		documents.find((document) => document.id === id) ?? null;
	addDeletingArtifact(id);

	try {
		const payload = await deleteKnowledgeArtifact(id);
		if (payload.success === false) {
			throw new Error(
				payload.message ??
					payload.error ??
					$t("knowledge.failedRemoveArtifact"),
			);
		}
		await refreshKnowledgeLibrary();
		if (deletedDocument) {
			closeWorkspaceDocument(toWorkspaceDocument(deletedDocument).id);
		}
	} catch {
		reportDocumentFailure($t("knowledge.failedRemoveArtifact"), () =>
			executeRemoveArtifact(id),
		);
	} finally {
		removeDeletingArtifact(id);
	}
}

$effect(() => {
	const link =
		getKnowledgeTabFromUrl(kitPage.url) === "memory"
			? readMemoryLink(kitPage.url)
			: null;
	if (!link) {
		appliedMemoryLink = null;
		return;
	}
	untrack(() => {
		if (appliedMemoryLink === null) {
			if (memoryView) void memoryView.openLink(link);
			else memoryLink = link;
		}
		appliedMemoryLink = link;
	});
	// The link has done its work: a reload or Back shows the plain tab.
	if (browser) {
		void goto("?tab=memory", {
			replaceState: true,
			noScroll: true,
			keepFocus: true,
		});
	}
});

$effect(() => {
	const urlTab = getKnowledgeTabFromUrl(kitPage.url);
	activeTab = urlTab;
	if (urlTab === "memory") memoryVisited = true;
});

$effect(() => {
	documentTypeFilters = parseKnowledgeKindFilters(kitPage.url.searchParams);
	documentProjectOnly = kitPage.url.searchParams.get("project") === "1";
});

$effect(() => {
	documentFileFamilyFilter = getFileFamilyFilterFromUrl(kitPage.url);
});

// Keep rows the reader already loaded. A cold history restore can ask for one
// preceding window; more distant results remain reachable via Earlier results.
let rangeRequest = 0;
let rangeLoading = $state(false);
let installedRange: {
	key: string;
	first: number;
	visibleStart: number;
	page: number;
} | null = null;
onDestroy(() => {
	rangeRequest += 1;
	linkedProjectsRequest += 1;
});

async function installDocumentRange(
	library: PageProps["data"]["library"],
	url: URL,
) {
	const request = ++rangeRequest;
	const params = new URLSearchParams(url.search);
	params.delete("page");
	params.delete("more");
	const key = params.toString();
	const page = library.pagination.page;
	const first = library.startPage ?? page;
	const windowStart = library.windowStartPage ?? page;
	const windowPages = page - windowStart + 1;
	const pageSize = library.pagination.pageSize;
	const trailing = library.documents ?? [];
	const previous = installedRange;
	const mayReuse =
		previous?.key === key &&
		previous.first === first &&
		previous.page !== page &&
		previous.visibleStart <= windowStart &&
		previous.page >= windowStart - 1;
	const visibleStart = mayReuse
		? previous.visibleStart
		: Math.max(first, windowStart - windowPages);
	const prefixCount = (windowStart - visibleStart) * pageSize;
	let prefix = mayReuse ? documents.slice(0, prefixCount) : [];
	const restorePrefix = !mayReuse && prefixCount > 0;

	if (!mayReuse) {
		documents = trailing;
		documentVisibleStartPage = windowStart;
		installedRange = null;
	}
	rangeLoading = restorePrefix;
	try {
		if (restorePrefix) {
			params.set("page", String(windowStart - 1));
			params.set("more", String(visibleStart));
			const result = await preloadData(`/knowledge?${params}`);
			if (request !== rangeRequest) return;
			if (
				result.type !== "loaded" ||
				result.status !== 200 ||
				!result.data.library
			) {
				throw new Error("Could not restore the Documents range");
			}
			const earlier: PageProps["data"]["library"] = result.data.library;
			prefix = earlier.documents;
		}
		const trailingIds = new Set(trailing.map((document) => document.id));
		documents = [
			...prefix.filter((document) => !trailingIds.has(document.id)),
			...trailing,
		];
		documentVisibleStartPage = visibleStart;
		installedRange = { key, first, visibleStart, page };
	} catch {
		if (request === rangeRequest) {
			reportDocumentFailure($t("knowledge.loadDocumentsFailed"), async () => {
				if (request === rangeRequest) await installDocumentRange(library, url);
			});
		}
	} finally {
		if (request === rangeRequest) rangeLoading = false;
	}
}

$effect(() => {
	const library = data.library;
	const url = kitPage.url;
	untrack(() => {
		void installDocumentRange(library, url);
	});
	documentPaginationLimit = library.pagination.pageSize;
	documentCurrentPage = library.pagination.page;
	documentTotalItems = library.pagination.totalItems;
	documentTotalPages = library.pagination.totalPages;
	documentSearchQuery = library.query;
	documentSortKey = library.sort.key;
	documentSortDirection = library.sort.direction;
	documentCountsByKind = library.countsByKind;
	documentCountsByFileFamily = library.countsByFileFamily;
});
</script>

<svelte:head>
	<title>{$t('knowledge.title')}</title>
</svelte:head>

<div class="knowledge-page flex h-full min-h-0 overflow-hidden bg-surface-page">
	<!-- The padding lives on the inner column, not on the scroll container: a
	     sticky header stops at its scroll container's padding edge, so 24px of
	     padding here left the Documents header pinned 24px below the top. -->
	<div data-page-column data-testid="knowledge-scroller" class="main-content min-w-0 flex flex-1 flex-col overflow-y-auto">
		<div class="knowledge-column mx-auto box-border flex w-full flex-col gap-6 px-(--section-gutter) py-6 [--section-gutter:--spacing(4)] md:[--section-gutter:--spacing(6)]">
			<div class="px-1">
				<!-- One page title across the app: 1.75rem serif, not a per-page size. -->
				<h1 class="page-title font-serif text-text-primary">
					{$t('knowledge.title')}
				</h1>
			</div>

			<SectionLayout>
				{#snippet index()}
					<SectionIndex
						items={knowledgeSections}
						current={activeTab}
						mode="switch"
						hash="none"
						ariaLabel={$t("sectionIndex.knowledge")}
						onSelect={handlePageSwitcherChange}
					/>
				{/snippet}

				{#if activeTab === "memory" || memoryVisited}
					<div hidden={activeTab!=="memory"} id="memory" data-section="memory">
						<KnowledgeMemoryView bind:this={memoryView} memoryEnabled={data.memoryEnabled ?? null} layout={data.memoryLayout ?? "list"} initialScope={memoryLink?.scope} initialEntryId={memoryLink?.entryId ?? undefined} initialQuery={memoryLink?.query} onPersonalCount={(count) => (personalMemoryCount = count)} />
					</div>
				{/if}
				{#if activeTab === "documents"}
					<div id="documents" data-section="documents">
						<DocumentsList
							documents={documents}
							loading={documentsNavigating || rangeLoading}
							paginationLimit={documentPaginationLimit}
							currentPage={documentCurrentPage}
							startPage={documentVisibleStartPage}
							totalDocuments={documentTotalItems}
							totalPages={documentTotalPages}
							searchQuery={documentSearchQuery}
							sortKey={documentSortKey}
							sortDirection={documentSortDirection}
							serverManaged={true}
							typeFilters={documentTypeFilters}
							projectOnly={documentProjectOnly}
							onProjectOnlyChange={handleDocumentProjectOnlyChange}
							onClearFilters={handleClearDocumentFilters}
							countsByKind={documentCountsByKind}
							onTypeFiltersChange={handleDocumentTypeFiltersChange}
							fileFamilyFilter={documentFileFamilyFilter}
							countsByFileFamily={documentCountsByFileFamily}
							onFileFamilyFilterChange={handleDocumentFileFamilyFilterChange}
							bulkDeleteSuccessVersion={bulkDeleteSuccessVersion}
							onPageChange={handleDocumentPageChange}
							onSearchQueryChange={handleDocumentSearchQueryChange}
							onSortChange={handleDocumentSortChange}
							onSelect={handleDocumentSelect}
							onDelete={handleDocumentDelete}
							onBulkDelete={handleBulkDocumentDelete}
							onDownload={handleDocumentDownload}
							onDownloadArtifact={handleArtifactDownload}
							onUpload={handleDocumentsUpload}
							onRetryExtraction={handleExtractionRetry}
							onCancelExtraction={handleExtractionCancel}
							onReextract={handleReextract}
							onLoadReextractTiers={fetchReextractTiers}
							{linkedProjectsByArtifactId}
						/>
					</div>
				{/if}
			</SectionLayout>
		</div>
	</div>

	<KnowledgeWorkspaceCoordinatorComponent
		bind:this={workspaceCoordinator}
		{documents}
		openRequest={workspaceOpenRequest}
		onJumpToSource={jumpToWorkspaceSource}
		onDeleteDocument={handleDocumentDelete}
		currentUser={data.user}
	/>
</div>

{#if documentDeleteCandidateId}
	{@const candidateName = documents.find(
		(document) => document.id === documentDeleteCandidateId,
	)?.name}
	<ConfirmDialog
		title={$t('knowledge.deleteDocument')}
		message={candidateName
			? $t('knowledge.deleteDocumentQuestion', { name: candidateName })
			: $t('knowledge.deleteDocumentQuestionUnnamed')}
		confirmText={$t('common.delete')}
		confirmVariant="danger"
		onCancel={() => (documentDeleteCandidateId = null)}
		onConfirm={() => {
			const targetId = documentDeleteCandidateId;
			documentDeleteCandidateId = null;
			if (targetId) {
				void executeRemoveArtifact(targetId);
			}
		}}
	/>
{/if}

{#if bulkDeleteCandidateIds}
	<ConfirmDialog
		title={$t('knowledge.deleteDocuments')}
		message={$t('knowledge.deleteDocumentsQuestion', {
			count: bulkDeleteCandidateIds.length,
		})}
		confirmText={$t('common.delete')}
		confirmVariant="danger"
		onCancel={() => (bulkDeleteCandidateIds = null)}
		onConfirm={() => {
			const targetIds = bulkDeleteCandidateIds;
			bulkDeleteCandidateIds = null;
			if (targetIds) {
				void executeBulkDocumentDelete(targetIds);
			}
		}}
	/>
{/if}

<style>
	.knowledge-column {
		max-width: calc(var(--section-index-w, 224px) + var(--space-xl) + var(--section-body-w, 880px) + 2 * var(--section-gutter));
	}

	.page-title {
		font-size: 1.75rem;
		letter-spacing: -0.02em;
		line-height: 1.2;
	}

</style>
