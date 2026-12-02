<script lang="ts">
import { tick, untrack } from "svelte";
import {
	backdropFade,
	deregisterDialog,
	hasOpenDialog,
	isTopmostDialog,
	registerDialog,
	panelScale,
	panelSlide,
} from "$lib/components/ui/DialogShell.svelte";
import { goto } from "$app/navigation";
import { browser } from "$app/environment";
import { t, type I18nKey } from "$lib/i18n";
import { conversationDisplayTitle } from "$lib/shared/conversation-title";
import {
	matchRanges,
	foldForSearch,
	SEARCH_MIN_QUERY_CHARS,
	searchTerms,
	plainSearchSnippet,
} from "$lib/shared/workspace-search-text";
import { getFocusableElements } from "$lib/utils/focus-trap";
import { formatAgo } from "$lib/utils/time";
import {
	isPhoneViewport,
	isTouchDevice,
	watchPhoneViewport,
} from "$lib/utils/viewport.svelte";
import { chordsAreDrawn } from "$lib/components/artifacts/document/keyboard-shortcuts";
import { videoDurationLabel } from "$lib/components/artifacts/video/video-card-view";
import { MOTION_DURATION, MOTION_EASE } from "$lib/utils/motion";
import { startNewChat } from "$lib/client/new-chat";
import { portalToBody } from "$lib/utils/portal";
import { bestFirst, type SearchRow } from "./best-first";
import {
	AppWindow,
	BookOpen,
	Brain,
	ChevronRight,
	ExternalLink,
	FileText,
	FileUp,
	Film,
	Image,
	LayoutDashboard,
	MessageSquare,
	NotebookPen,
	Play,
	Presentation,
	Plus,
	Upload,
	Search,
	SquarePen,
	TextSearch,
	X,
} from "@lucide/svelte";
import Spinner from "../ui/Spinner.svelte";
import {
	buildChatSourceMessageHref,
	buildKnowledgeWorkspaceHref,
} from "$lib/client/document-workspace-navigation";
import { fetchWorkspaceSearch } from "$lib/client/api/workspace-search";
import {
	buildSearchScopeChips,
	formatScopeCount,
	resolveActiveScope,
	rowMatchesScope,
	type SearchScopeId,
	summariseTotals,
} from "./search-scopes";
import {
	currentConversationId,
	sidebarOpen,
	SIDEBAR_DESKTOP_BREAKPOINT,
} from "$lib/stores/ui";
import type {
	WorkspaceSearchBadge,
	WorkspaceSearchConversationResult,
	WorkspaceSearchDocumentResult,
	WorkspaceSearchKind,
	WorkspaceSearchMemoryResult,
	WorkspaceSearchResponse,
} from "$lib/server/services/workspace-search/types";

type SearchSection = {
	kind: WorkspaceSearchKind;
	titleKey: I18nKey;
	rows: SearchRow[];
	/** The kind's true count when "Show all" would show more than this section does. */
	showAllTotal: number | null;
	/** Another page of this kind can be loaded. */
	canLoadMore: boolean;
};

const ACTIONS = [
	{ id: "new", label: "sidebar.newChat", icon: Plus },
	{ id: "knowledge", label: "search.openKnowledgeBase", icon: BookOpen },
	{ id: "upload", label: "search.uploadFile", icon: Upload },
] as const;
type SearchAction = (typeof ACTIONS)[number];
type PaletteRow = SearchRow | SearchAction;

const SCOPE_LABEL_KEYS: Record<SearchScopeId, I18nKey> = {
	all: "searchModal.scopeAll",
	chats: "searchModal.scopeConversations",
	memory: "searchModal.scopeMemory",
	documents: "searchModal.scopeDocuments",
	media: "searchModal.scopeMedia",
	apps: "searchModal.scopeApps",
};

// "Show all 12 chats": the link names what it opens, for a screen reader too.
const SHOW_ALL_KEYS: Record<WorkspaceSearchKind, I18nKey> = {
	chats: "searchModal.showAllChats",
	memory: "searchModal.showAllMemory",
	documents: "searchModal.showAllDocuments",
	media: "searchModal.showAllMedia",
	apps: "searchModal.showAllApps",
};

// A picture, a video, a Document, Slides, a Canvas and an App say their kind in
// the app's own words (`artifacts.type.*`); only the file kinds have words here.
const BADGE_KEYS: Record<WorkspaceSearchBadge, I18nKey> = {
	document: "artifacts.type.document",
	slides: "artifacts.type.slides",
	canvas: "artifacts.type.canvas",
	app: "artifacts.type.app",
	image: "artifacts.type.image",
	video: "artifacts.type.video",
	uploaded: "searchModal.badgeUploaded",
	generated: "searchModal.badgeGenerated",
	report: "searchModal.badgeReport",
	skill_note: "searchModal.badgeSkillNote",
};

type HighlightPart = {
	text: string;
	highlight: boolean;
};

let {
	isOpen = false,
	onClose = () => {},
}: {
	isOpen?: boolean;
	onClose?: () => void;
} = $props();

let searchQuery = $state("");
// The answer for the chosen scope, with every page loaded so far appended.
let searchResponse = $state<WorkspaceSearchResponse | null>(null);
let searchLoading = $state(false);
let loadingMore = $state(false);
let searchError = $state(false);
let activeRowId = $state<string | null>(null);
// The chip the user picked. What is actually applied is `activeScope` below,
// which falls back to All when the pick has nothing in it any more.
let requestedScope = $state<SearchScopeId>("all");
let modalRef = $state<HTMLDivElement | undefined>(undefined);
const layerId = Symbol("workspace-search");
let layerRef = $state<HTMLDivElement>();
let isSheet = $state(false);
const paletteTransition = $derived(isSheet ? panelSlide : panelScale);
const paletteIntro = $derived({
	duration: isSheet ? MOTION_DURATION.emphasis : MOTION_DURATION.standard,
	easing: isSheet ? MOTION_EASE.emphasis : MOTION_EASE.out,
	start: 0.95,
});
const paletteOutro = $derived({
	duration: isSheet ? MOTION_DURATION.standard : MOTION_DURATION.micro,
	easing: MOTION_EASE.in,
	start: 0.95,
});
let searchInputRef = $state<HTMLInputElement | undefined>(undefined);
let previousFocus: HTMLElement | null = null;
let wasOpen = false;
let latestRequestId = 0;
let lastStartedQuery: string | null = null;
let lastStartedKey: string | null = null;
let completedQuery = $state<string | null>(null);
// Rows whose thumbnail failed to load: they keep their kind's icon tile.
let failedPreviews = $state<Record<string, true>>({});
// The request of the query on screen; a query typed over cancels the one before.
let searchAbort: AbortController | null = null;

const SEARCH_DEBOUNCE_MS = 180;

const trimmedSearchQuery = $derived(searchQuery.trim());
const requestedSearchQuery = $derived(
	trimmedSearchQuery.length >= SEARCH_MIN_QUERY_CHARS ? trimmedSearchQuery : "",
);
const waitingForQuery = $derived(
	Boolean(
		requestedSearchQuery &&
			searchTerms(requestedSearchQuery).length &&
			completedQuery !== requestedSearchQuery &&
			!searchError,
	),
);
const isQueryMode = $derived((searchResponse?.mode ?? "default") === "query");
const totals = $derived(
	searchResponse?.totals ?? {
		chats: 0,
		memory: 0,
		documents: 0,
		media: 0,
		apps: 0,
	},
);
const scopeChips = $derived(
	buildSearchScopeChips(totals, searchResponse?.memorySearchable ?? false),
);
const activeScope = $derived(resolveActiveScope(requestedScope, scopeChips));
const showActions = $derived(
	!trimmedSearchQuery &&
		activeScope === "all" &&
		!searchLoading &&
		!isQueryMode,
);

const conversationRows = $derived(
	(searchResponse?.conversations ?? []).map(
		(conversation): SearchRow => ({
			id: `conversation:${conversation.id}:${conversation.match.messageId ?? ""}`,
			kind: "conversation",
			conversation,
		}),
	),
);
const memoryRows = $derived(
	(searchResponse?.memories ?? []).map(
		(memory): SearchRow => ({
			id: `memory:${memory.id}`,
			kind: "memory",
			memory,
		}),
	),
);
const documentRows = $derived(
	(searchResponse?.documents ?? []).map(
		(document): SearchRow => ({
			id: `document:${document.displayArtifactId}`,
			kind: "document",
			document,
		}),
	),
);

/** What the scope logic needs to know about a row, and nothing more. */
function toScopeableRow(row: SearchRow) {
	return {
		id: row.id,
		kind: row.kind,
		searchKind: row.kind === "document" ? row.document.searchKind : undefined,
	};
}

function rowsInScope(rows: SearchRow[]): SearchRow[] {
	return rows.filter((row) =>
		rowMatchesScope(toScopeableRow(row), activeScope),
	);
}

const searchSections = $derived.by<SearchSection[]>(() => {
	const response = searchResponse;
	if (!response) return [];
	const loadedForScope =
		activeScope !== "all" &&
		response.scope === activeScope &&
		response.nextCursor !== null;
	function buildSection(
		kind: WorkspaceSearchKind,
		titleKey: I18nKey,
		rows: SearchRow[],
	): SearchSection | null {
		const shown = rowsInScope(rows);
		if (!shown.length) return null;
		return {
			kind,
			titleKey,
			rows: shown,
			showAllTotal:
				isQueryMode && activeScope === "all" && totals[kind] > shown.length
					? totals[kind]
					: null,
			canLoadMore: loadedForScope && activeScope === kind,
		};
	}
	const ofKind = (kind: "documents" | "media" | "apps") =>
		documentRows.filter(
			(row) => row.kind === "document" && row.document.searchKind === kind,
		);

	return [
		buildSection("chats", "searchModal.scopeConversations", conversationRows),
		buildSection("memory", "searchModal.scopeMemory", memoryRows),
		buildSection(
			"documents",
			"searchModal.scopeDocuments",
			ofKind("documents"),
		),
		buildSection("media", "searchModal.scopeMedia", ofKind("media")),
		buildSection("apps", "searchModal.scopeApps", ofKind("apps")),
	].filter((entry): entry is SearchSection => entry !== null);
});
const resultRows = $derived(searchSections.flatMap((entry) => entry.rows));
const rankedRows = $derived(
	activeScope === "all" || !isQueryMode ? bestFirst(resultRows) : resultRows,
);
const topResult = $derived(
	isQueryMode && activeScope === "all" ? rankedRows[0] : undefined,
);
const visibleRows = $derived<readonly PaletteRow[]>(
	waitingForQuery ||
		searchLoading ||
		(searchError && completedQuery !== requestedSearchQuery) ||
		(trimmedSearchQuery.length > 0 &&
			trimmedSearchQuery.length < SEARCH_MIN_QUERY_CHARS)
		? []
		: [...rankedRows, ...(showActions ? ACTIONS : [])],
);
const hasResults = $derived(resultRows.length > 0);
const resultSummary = $derived(summariseTotals(totals));
const activeResultElementId = $derived(
	activeRowId ? searchResultElementId(activeRowId) : undefined,
);
// The words of the query, folded the way the server matched them, so a word typed
// without accents or in another order is lit in the text it found. The view
// before a query matched nothing, so it lights nothing.
const highlightTerms = $derived(
	isQueryMode ? searchTerms(searchResponse?.query ?? "") : [],
);

function mountLayer(node: HTMLElement) {
	const portal = portalToBody(node);
	const previousOverflow = document.body.style.overflow;
	document.body.style.overflow = "hidden";
	registerDialog(layerId);
	isSheet = isPhoneViewport();
	const stopWatching = watchPhoneViewport((phone) => (isSheet = phone));
	return {
		destroy() {
			stopWatching();
			portal.destroy();
			deregisterDialog(layerId);
			if (!hasOpenDialog()) document.body.style.overflow = previousOverflow;
		},
	};
}

$effect(() => {
	const node = layerRef;
	if (!isSheet || !node) return;
	const viewport = window.visualViewport;
	function measure() {
		if (!node) return;
		const zoom = node.currentCSSZoom || 1;
		const height = viewport?.height ?? window.innerHeight;
		const bottom = window.innerHeight - height - (viewport?.offsetTop ?? 0);
		node.style.setProperty("--dialog-visible-height", `${height / zoom}px`);
		node.style.setProperty(
			"--dialog-visible-bottom",
			`${Math.max(0, bottom) / zoom}px`,
		);
	}
	measure();
	window.addEventListener("resize", measure);
	viewport?.addEventListener("resize", measure);
	viewport?.addEventListener("scroll", measure);
	return () => {
		window.removeEventListener("resize", measure);
		viewport?.removeEventListener("resize", measure);
		viewport?.removeEventListener("scroll", measure);
	};
});

function searchResultElementId(rowId: string) {
	return `workspace-search-result-${rowId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
}

$effect(() => {
	if (!browser || !isOpen || wasOpen) {
		wasOpen = isOpen;
		return;
	}

	previousFocus =
		document.activeElement instanceof HTMLElement
			? document.activeElement
			: null;

	void tick().then(() => {
		if (!isTouchDevice()) {
			searchInputRef?.focus();
			return;
		}
		modalRef?.focus();
	});

	wasOpen = true;
});

$effect(() => {
	if (!browser || !isOpen) return;

	const query = requestedSearchQuery;
	// Invalidate an in-flight response as soon as its query is replaced.
	if (untrack(() => lastStartedQuery) !== query) {
		latestRequestId += 1;
		lastStartedKey = null;
		searchAbort?.abort();
		searchError = false;
	}
	const delay = query ? SEARCH_DEBOUNCE_MS : 0;
	const timeout = window.setTimeout(() => {
		void runWorkspaceSearch(
			query,
			untrack(() => requestedScope),
		);
	}, delay);

	return () => window.clearTimeout(timeout);
});

$effect(() => {
	if (!isOpen) return;
	if (!visibleRows.length) {
		activeRowId = null;
		return;
	}
	if (!activeRowId || !visibleRows.some((row) => row.id === activeRowId)) {
		activeRowId = visibleRows[0].id;
	}
});

/**
 * The results pane scrolls, so arrowing past the fold has to bring the row
 * with it — otherwise ↓ moves a highlight the reader cannot see, and ↵ opens
 * something that was never on screen. `nearest` keeps the list still while
 * the active row is already visible.
 */
function scrollActiveRowIntoView() {
	if (!browser || !activeRowId) return;
	const row = document.getElementById(searchResultElementId(activeRowId));
	// jsdom (and any other host without a layout engine) has no
	// scrollIntoView; keeping a row on screen is never worth throwing over.
	if (typeof row?.scrollIntoView !== "function") return;
	row.scrollIntoView({ block: "nearest" });
}

/** The chip row scrolls sideways on a phone: the chosen chip is brought into view. */
function scrollChipIntoView(id: SearchScopeId) {
	if (!browser) return;
	const chip = modalRef?.querySelector<HTMLElement>(
		`[data-testid="search-scope-${id}"]`,
	);
	if (typeof chip?.scrollIntoView !== "function") return;
	chip.scrollIntoView({ inline: "nearest", block: "nearest" });
}

async function runWorkspaceSearch(query: string, scope: SearchScopeId) {
	// Before anything is typed there is one view; a chip only narrows it.
	const kind = query ? scope : "all";
	const key = JSON.stringify([query, kind]);
	if (key === lastStartedKey && completedQuery === query && !searchError)
		return;

	const requestId = ++latestRequestId;
	lastStartedKey = key;
	lastStartedQuery = query;
	searchLoading = true;
	loadingMore = false;
	searchError = false;
	// The server's work for a query typed over is wasted: cancel its request.
	searchAbort?.abort();
	const controller = new AbortController();
	searchAbort = controller;

	try {
		const response = (await fetchWorkspaceSearch({
			query,
			...(kind === "all" ? {} : { scope: kind }),
			signal: controller.signal,
		})) as WorkspaceSearchResponse;
		if (requestId !== latestRequestId) return;
		completedQuery = query;
		searchResponse = {
			...response,
			conversations: response.conversations ?? [],
			memories: response.memories ?? [],
			documents: response.documents ?? [],
			totals: response.totals ?? totals,
			memorySearchable: response.memorySearchable ?? false,
			nextCursor: response.nextCursor ?? null,
		};
		// A kind with nothing for this query is no longer a chip worth being on.
		if (kind !== "all" && searchResponse.totals[kind] === 0) {
			requestedScope = "all";
			lastStartedKey = null;
			void runWorkspaceSearch(query, "all");
		}
	} catch {
		if (requestId !== latestRequestId) return;
		searchError = true;
	} finally {
		if (requestId === latestRequestId) {
			searchLoading = false;
		}
		if (searchAbort === controller) searchAbort = null;
	}
}

/** A later page's rows that are not shown yet: a row that moved between pages appears once. */
function appendNew<T>(
	shown: readonly T[],
	next: readonly T[],
	keyOf: (row: T) => string,
): T[] {
	const seen = new Set(shown.map(keyOf));
	return [...shown, ...next.filter((row) => !seen.has(keyOf(row)))];
}

/**
 * The next page of the chosen kind, appended after the ones already shown. It
 * asks with the shown answer's query, not the box's: a click inside the
 * debounce must not append a page of a query that is not on screen.
 */
async function loadMore() {
	const current = searchResponse;
	if (completedQuery !== requestedSearchQuery) return;
	if (!current?.nextCursor || loadingMore || activeScope === "all") return;
	const requestId = latestRequestId;
	loadingMore = true;
	try {
		const page = (await fetchWorkspaceSearch({
			query: current.query,
			scope: activeScope,
			cursor: current.nextCursor,
		})) as WorkspaceSearchResponse;
		if (requestId !== latestRequestId) return;
		searchResponse = {
			...current,
			conversations: appendNew(
				current.conversations,
				page.conversations ?? [],
				(row) => row.id,
			),
			memories: appendNew(
				current.memories,
				page.memories ?? [],
				(row) => row.id,
			),
			documents: appendNew(
				current.documents,
				page.documents ?? [],
				(row) => row.displayArtifactId,
			),
			totals: page.totals ?? current.totals,
			nextCursor: page.nextCursor ?? null,
		};
	} catch {
		if (requestId === latestRequestId) searchError = true;
	} finally {
		if (requestId === latestRequestId) loadingMore = false;
		keepFocusInDialog();
	}
}

/**
 * Show all and the last Load more go away once used; the focus they held
 * would fall to the page. It goes back to the search box (or the dialog, on a
 * touch screen, where focusing the box would open the keyboard).
 */
function keepFocusInDialog() {
	void tick().then(() => {
		const active = document.activeElement;
		if (active && active !== document.body && modalRef?.contains(active)) {
			return;
		}
		if (isTouchDevice()) modalRef?.focus();
		else searchInputRef?.focus();
	});
}

function selectScope(id: SearchScopeId) {
	if (
		id !== "all" &&
		!scopeChips.some((chip) => chip.id === id && chip.count > 0)
	) {
		return;
	}
	requestedScope = id;
	void tick().then(() => scrollChipIntoView(id));
	// Before anything is typed the chip only narrows the recents; with a query it
	// asks the server for that kind's page.
	if (requestedSearchQuery) void runWorkspaceSearch(requestedSearchQuery, id);
}

function handleClose() {
	latestRequestId += 1;
	searchAbort?.abort();
	searchAbort = null;
	// A thumbnail that failed on a network blip is tried again at the next open.
	failedPreviews = {};
	searchQuery = "";
	searchResponse = null;
	searchLoading = false;
	loadingMore = false;
	searchError = false;
	activeRowId = null;
	lastStartedKey = null;
	lastStartedQuery = null;
	completedQuery = null;
	requestedScope = "all";
	onClose();
	previousFocus?.focus();
	previousFocus = null;
}

function moveActiveRow(offset: number) {
	if (!visibleRows.length) return;
	const currentIndex = Math.max(
		0,
		visibleRows.findIndex((row) => row.id === activeRowId),
	);
	const nextIndex =
		(currentIndex + offset + visibleRows.length) % visibleRows.length;
	activeRowId = visibleRows[nextIndex].id;
	void tick().then(scrollActiveRowIntoView);
}

function activeOrFirstRow() {
	return visibleRows.find((row) => row.id === activeRowId) ?? visibleRows[0];
}

// The legend of keys at the foot is not drawn where the primary pointer is a
// finger (FB-9): the modal opens on the reader's action, so the pointer is known.
const showsKeyLegend = chordsAreDrawn();

// ⌘ on a Mac, Ctrl everywhere else — the same detection the sidebar's ⌘K
// chip uses. Computed once; the platform does not change mid-session.
const newTabModifierLabel = (() => {
	if (!browser) return "Ctrl";
	const nav = navigator as Navigator & {
		userAgentData?: { platform?: string };
	};
	const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
	return /mac/i.test(platform) ? "⌘" : "Ctrl";
})();

// An ordinary button takes Enter directly. Arrows can move the selection
// away from a focused result, and modified Enter always follows the selection.
function shouldLetFocusedButtonHandleEnter(event: KeyboardEvent) {
	if (event.metaKey || event.ctrlKey) return false;
	return (
		event.key === "Enter" &&
		event.target instanceof HTMLButtonElement &&
		(!event.target.id.startsWith("workspace-search-result-") ||
			event.target.id === activeResultElementId)
	);
}

function handleKeydown(event: KeyboardEvent) {
	if (
		!isOpen ||
		!isTopmostDialog(layerId) ||
		event.isComposing ||
		event.defaultPrevented
	)
		return;

	if (event.key === "Escape") {
		event.preventDefault();
		event.stopImmediatePropagation();
		handleClose();
		return;
	}

	if (event.key === "ArrowDown") {
		event.preventDefault();
		moveActiveRow(1);
		return;
	}

	if (event.key === "ArrowUp") {
		event.preventDefault();
		moveActiveRow(-1);
		return;
	}

	if (event.key === "Enter" && !shouldLetFocusedButtonHandleEnter(event)) {
		const row = activeOrFirstRow();
		if (row) {
			event.preventDefault();
			if (event.metaKey || event.ctrlKey) {
				if ("kind" in row) openRowInNewTab(row);
			} else {
				void activateRow(row);
			}
		}
		return;
	}

	if (event.key === "Tab") {
		// The rendered-only filtering and canonical selector are shared with
		// every other migrated trap (src/lib/utils/focus-trap.ts); the wrap
		// decision below stays local because it differs from the shared
		// trapTabKey in one deliberate way — Tab/Shift+Tab starting from
		// OUTSIDE the modal goes to the element in the direction of travel
		// (Shift+Tab -> last, Tab -> first), not always to the first element.
		const focusableElements = getFocusableElements(modalRef);
		if (focusableElements.length === 0) return;

		const firstElement = focusableElements[0];
		const lastElement = focusableElements[focusableElements.length - 1];
		const activeElement = document.activeElement;

		if (
			activeElement instanceof HTMLElement &&
			modalRef &&
			!modalRef.contains(activeElement)
		) {
			event.preventDefault();
			(event.shiftKey ? lastElement : firstElement).focus();
			return;
		}

		if (event.shiftKey && activeElement === firstElement) {
			event.preventDefault();
			lastElement.focus();
		} else if (!event.shiftKey && activeElement === lastElement) {
			event.preventDefault();
			firstElement.focus();
		}
	}
}

async function activateAction(action: SearchAction) {
	handleClose();
	if (action.id === "new") {
		await startNewChat(goto);
		if (window.innerWidth < SIDEBAR_DESKTOP_BREAKPOINT) sidebarOpen.set(false);
		return;
	}
	await goto("/knowledge", { keepFocus: action.id === "upload" });
	if (window.innerWidth < SIDEBAR_DESKTOP_BREAKPOINT) sidebarOpen.set(false);
	if (action.id === "upload") {
		await tick();
		document.getElementById("knowledge-documents-upload")?.focus();
	}
}

async function activateRow(row: PaletteRow) {
	if (!("kind" in row)) {
		await activateAction(row);
		return;
	}
	if (row.kind === "conversation") {
		await openConversation(row.conversation);
		return;
	}
	if (row.kind === "memory") {
		await openMemory(row.memory);
		return;
	}
	await openDocument(row.document);
}

/** Where a row goes — the same destination Enter would navigate to. */
function rowHref(row: SearchRow): string {
	if (row.kind === "conversation") return conversationHref(row.conversation);
	if (row.kind === "memory") return row.memory.href;
	return (
		row.document.href ||
		buildKnowledgeWorkspaceHref({
			artifactId: row.document.displayArtifactId,
			filename: documentFilename(row.document),
			mimeType: row.document.mimeType,
		})
	);
}

/**
 * ⌘↵ / Ctrl+↵ opens the active row in a new tab and LEAVES the palette open,
 * because opening several results in turn is the only reason to want a new
 * tab in the first place.
 */
function openRowInNewTab(row: SearchRow) {
	if (!browser) return;
	window.open(rowHref(row), "_blank", "noopener,noreferrer");
}

function conversationHref(conversation: WorkspaceSearchConversationResult) {
	if (conversation.match.type === "body" && conversation.match.messageId) {
		return buildChatSourceMessageHref({
			conversationId: conversation.id,
			assistantMessageId: conversation.match.messageId,
		});
	}
	return conversation.href || `/chat/${conversation.id}`;
}

async function openConversation(
	conversation: WorkspaceSearchConversationResult,
) {
	currentConversationId.set(conversation.id);
	handleClose();
	await goto(conversationHref(conversation));
	if (window.innerWidth < SIDEBAR_DESKTOP_BREAKPOINT) {
		sidebarOpen.set(false);
	}
}

function documentFilename(document: WorkspaceSearchDocumentResult) {
	return document.name;
}

function documentTitle(document: WorkspaceSearchDocumentResult) {
	return document.documentLabel?.trim() || document.name;
}

async function openDocument(document: WorkspaceSearchDocumentResult) {
	handleClose();
	await goto(
		document.href ||
			buildKnowledgeWorkspaceHref({
				artifactId: document.displayArtifactId,
				filename: documentFilename(document),
				mimeType: document.mimeType,
			}),
	);
	if (window.innerWidth < SIDEBAR_DESKTOP_BREAKPOINT) {
		sidebarOpen.set(false);
	}
}

async function openMemory(memory: WorkspaceSearchMemoryResult) {
	handleClose();
	await goto(memory.href);
	if (window.innerWidth < SIDEBAR_DESKTOP_BREAKPOINT) {
		sidebarOpen.set(false);
	}
}

function sourceConversationHref(document: WorkspaceSearchDocumentResult) {
	return document.sourceHref;
}

async function openDocumentSource(
	event: MouseEvent,
	document: WorkspaceSearchDocumentResult,
) {
	event.stopPropagation();
	const href = sourceConversationHref(document);
	if (!href) return;
	handleClose();
	await goto(href);
}

function resultMeta(row: SearchRow) {
	let speaker = "";
	let date: string | number | null;
	let location: string;
	if (row.kind === "conversation") {
		const { match, updatedAt, projectName } = row.conversation;
		if (match.messageRole === "user") speaker = $t("search.youSaid");
		if (match.messageRole === "assistant") speaker = $t("search.alfySaid");
		date = updatedAt;
		location = projectName?.trim() || $t("searchModal.scopeConversations");
	} else if (row.kind === "memory") {
		date = row.memory.lastSaidAt;
		location =
			row.memory.scope.kind === "personal"
				? $t("memoryNew.personal")
				: row.memory.projectName?.trim() || $t("memoryNew.project");
	} else {
		const { updatedAt, originConversationTitle } = row.document;
		date = updatedAt;
		location = originConversationTitle
			? $t("searchModal.madeIn", {
					chat: conversationDisplayTitle(
						originConversationTitle,
						$t("chat.untitledConversation"),
					),
				})
			: $t("sidebar.knowledgeBase");
	}
	return [speaker, date ? formatAgo(date, { t: $t }) : "", location]
		.filter(Boolean)
		.join(" · ");
}

function shownPreview(row: SearchRow) {
	if (row.kind !== "document" || failedPreviews[row.id]) return null;
	return row.document.preview;
}

function resultSnippet(row: SearchRow, top: boolean) {
	if (row.kind === "memory") return "";
	if (row.kind === "conversation")
		return plainSearchSnippet(row.conversation.match.snippet);
	const file = row.document;
	if (top && file.badge === "app") {
		return plainSearchSnippet(file.summary || file.match.snippet);
	}
	if (top && file.badge === "document") {
		return plainSearchSnippet(file.summary || file.match.snippet);
	}
	return plainSearchSnippet(file.match.snippet);
}

function openingLines(row: SearchRow, top: boolean) {
	if (!top || row.kind !== "document" || row.document.badge !== "document")
		return [];
	const { openingText } = row.document;
	if (!openingText) return [];
	const title = foldForSearch(documentTitle(row.document));
	return openingText
		.split(/\r?\n/u)
		.map(plainSearchSnippet)
		.filter((line) => line && foldForSearch(line) !== title)
		.slice(0, 2);
}

function highlightParts(value: string | null | undefined): HighlightPart[] {
	const text = value ?? "";
	const ranges = matchRanges(text, highlightTerms);
	if (!text || ranges.length === 0) {
		return [{ text, highlight: false }];
	}

	const parts: HighlightPart[] = [];
	let index = 0;
	for (const range of ranges) {
		if (range.start > index) {
			parts.push({ text: text.slice(index, range.start), highlight: false });
		}
		parts.push({ text: text.slice(range.start, range.end), highlight: true });
		index = range.end;
	}
	if (index < text.length) {
		parts.push({ text: text.slice(index), highlight: false });
	}
	return parts;
}
</script>

<svelte:window onkeydown={handleKeydown} />

{#snippet words(value: string)}
	{#each highlightParts(value) as part}
		{#if part.highlight}<mark class="search-highlight">{part.text}</mark>{:else}{part.text}{/if}
	{/each}
{/snippet}

{#snippet result(row: SearchRow, top = false)}
	{@const preview = shownPreview(row)}
	{@const lines = openingLines(row, top)}
	{@const snippet = lines.length ? "" : resultSnippet(row, top)}
	{@const title = row.kind === 'conversation'
		? conversationDisplayTitle(row.conversation.title, $t('chat.untitledConversation'))
		: row.kind === 'memory' ? plainSearchSnippet(row.memory.text) : documentTitle(row.document)}
	{@const icon = row.kind === 'conversation'
		? (row.conversation.match.type === 'body' ? TextSearch : MessageSquare)
		: row.kind === 'memory' ? Brain : ({
			app: AppWindow, canvas: LayoutDashboard, image: Image, video: Film,
			slides: Presentation, document: SquarePen, report: BookOpen,
			skill_note: NotebookPen, uploaded: FileUp, generated: FileText,
		})[row.document.badge]}
	<div class="search-row" data-result-scope={row.kind === 'document' ? row.document.searchKind : row.kind === 'conversation' ? 'chats' : 'memory'}>
		<button
			id={searchResultElementId(row.id)}
			type="button"
			class="list-row list-row--option"
			class:is-active={row.id === activeRowId}
			class:list-row--lg={top}
			onfocus={() => (activeRowId = row.id)}
			onpointerenter={() => (activeRowId = row.id)}
			onclick={() => activateRow(row)}
		>
			<span class="list-lead" class:list-lead--thumb={preview} data-search-lead>
				{#if preview}
					<img
						onerror={() => (failedPreviews = { ...failedPreviews, [row.id]: true })}
						src={preview.src}
						alt=""
						width={preview.width ?? undefined}
						height={preview.height ?? undefined}
						loading="lazy"
						decoding="async"
					/>
					{#if row.kind === 'document' && row.document.badge === 'video'}
						<Play size={16} class="search-thumb-play" fill="currentColor" aria-hidden="true" />
						{#if row.document.durationMs}
							<span class="list-dur">{videoDurationLabel(row.document.durationMs)}</span>
						{/if}
					{/if}
				{:else}
					{@const Icon = icon}
					<Icon size={top ? 22 : 18} strokeWidth={1.75} aria-hidden="true" />
				{/if}
			</span>
			<span class="list-text">
				<span class="search-row-title">
					<span class="list-title">{@render words(title)}</span>
					{#if row.kind === 'document'}
						<span class="search-badge">{$t(BADGE_KEYS[row.document.badge])}</span>
						{#if row.document.documentFamilyStatus === 'historical'}
							<span class="search-badge">{$t('searchModal.badgeHistorical')}</span>
						{/if}
					{:else if row.kind === 'conversation' && row.conversation.id === $currentConversationId}
						<span class="search-badge">{$t('searchModal.badgeCurrent')}</span>
					{/if}
				</span>
				{#if lines.length}
					{#each lines as line}
						<span class="list-snip">{@render words(line)}</span>
					{/each}
				{:else if top && snippet}
					<span class="list-snip search-top-snippet">{@render words(snippet)}</span>
				{/if}
				<span class="list-meta">{resultMeta(row)}</span>
				{#if !top && snippet}
					<span class="list-snip">{@render words(snippet)}</span>
				{/if}
			</span>
			{#if showsKeyLegend && row.id === activeRowId}
				<kbd class="kbd" aria-hidden="true">&crarr;</kbd>
			{/if}
		</button>
		{#if row.kind === 'document' && sourceConversationHref(row.document)}
			<button
				type="button"
				class="btn-icon-bare btn-sm search-source"
				onclick={(event) => openDocumentSource(event, row.document)}
				aria-label={$t('searchModal.openSourceChat')}
				title={$t('searchModal.openSourceChat')}
			>
				<ExternalLink size={14} aria-hidden="true" />
			</button>
		{/if}
	</div>
{/snippet}

{#snippet heading(label: string)}
	<h3 class="section-head section-head--inset"><span class="section-title">{label}</span></h3>
{/snippet}

{#snippet empty(title: string, detail?: string, testId?: string)}
	<div class="empty empty--compact" data-kit data-testid={testId}>
		<span class="empty-icon"><Search size={20} strokeWidth={1.75} aria-hidden="true" /></span>
		<p class="empty-title">{title}</p>
		{#if detail}<p class="empty-text">{detail}</p>{/if}
	</div>
{/snippet}

{#snippet sectionControls(section: SearchSection)}
	{#if section.showAllTotal !== null}
		<button type="button" class="btn-ghost btn-sm search-more" onclick={() => {
			selectScope(section.kind);
			keepFocusInDialog();
		}}>
			{$t(SHOW_ALL_KEYS[section.kind], { count: formatScopeCount(section.showAllTotal) })}
			<ChevronRight size={13} aria-hidden="true" />
		</button>
	{/if}
	{#if section.canLoadMore}
		<button type="button" class="btn-ghost btn-sm search-more" disabled={loadingMore} onclick={loadMore}>
			{#if loadingMore}<Spinner size={13} />{/if}
			{$t('searchModal.loadMore')}
		</button>
	{/if}
{/snippet}

{#if isOpen}
	<div class="layer search-layer" bind:this={layerRef} use:mountLayer data-presentation={isSheet ? 'fullSheet' : 'centered'}>
		<div class="layer-stage layer-stage--top">
			<button
				type="button"
				class="scrim"
				tabindex="-1"
				aria-hidden="true"
				onclick={handleClose}
				in:backdropFade={{ duration: MOTION_DURATION.standard, easing: MOTION_EASE.out }}
				out:backdropFade={{ duration: MOTION_DURATION.micro, easing: MOTION_EASE.in }}
			></button>
			<div
				bind:this={modalRef}
				role="dialog"
				aria-modal="true"
				aria-labelledby="search-dialog-title"
				tabindex="-1"
				class="dialog dialog--sheet dialog--flush dialog--full search-palette"
				in:paletteTransition={paletteIntro}
				out:paletteTransition={paletteOutro}
			>
				<h2 id="search-dialog-title" class="sr-only">{$t('searchModal.title')}</h2>
				{#if isSheet}
					<button type="button" class="sheet-grabber" data-testid="dialog-sheet-grabber" aria-label={$t('common.close')} onclick={handleClose}></button>
				{/if}
				<div class="search-field">
					<Search size={18} aria-hidden="true" />
					<input
						bind:this={searchInputRef}
						bind:value={searchQuery}
						type="text"
						aria-label={$t('searchModal.inputLabel')}
						aria-activedescendant={activeResultElementId}
						role="searchbox"
						aria-controls="workspace-search-results"
						placeholder={$t('searchModal.placeholder')}
						autocomplete="off"
						autocapitalize="off"
						spellcheck="false"
						enterkeyhint="search"
						class="input--bare input--lg"
					/>
					{#if searchQuery}
						<button type="button" class="btn-icon-bare btn-sm" aria-label={$t('searchModal.clear')} onclick={() => {
							searchQuery = '';
							searchInputRef?.focus();
						}}><X size={16} aria-hidden="true" /></button>
					{/if}
					<button
						type="button"
						class="btn-icon-bare search-close"
						onclick={handleClose}
						aria-label={$t('searchModal.close')}
					>
						{#if isSheet || !showsKeyLegend}<X size={18} aria-hidden="true" />
						{:else}<kbd class="kbd" aria-hidden="true">Esc</kbd>{/if}
					</button>
				</div>

				<div class="chips chips--scroll chips--fade search-chips" role="group" aria-label={$t('searchModal.scopeLabel')}>
					{#each scopeChips as chip (chip.id)}
						<button
							type="button"
							class="chip"
							aria-pressed={activeScope === chip.id}
							aria-disabled={chip.id !== 'all' && chip.count === 0 ? 'true' : undefined}
							aria-label={isQueryMode
								? $t('searchModal.scopeCountLabel', { name: $t(SCOPE_LABEL_KEYS[chip.id]), count: formatScopeCount(chip.count) })
								: $t(SCOPE_LABEL_KEYS[chip.id])}
							data-testid={`search-scope-${chip.id}`}
							onclick={() => selectScope(chip.id)}
						>
							<span>{$t(SCOPE_LABEL_KEYS[chip.id])}</span>
							{#if isQueryMode && (chip.id !== 'all' || chip.count > 0)}
								<span class="chip-count">{formatScopeCount(chip.count)}</span>
							{/if}
						</button>
					{/each}
				</div>

				<div id="workspace-search-results" class="search-results" data-list-keyboard>
					{#if trimmedSearchQuery.length > 0 && trimmedSearchQuery.length < SEARCH_MIN_QUERY_CHARS}
						{@render empty($t('searchModal.keepTyping'), undefined, 'search-keep-typing')}
					{:else if searchLoading || waitingForQuery}
						<div role="status">
							<span class="sr-only">{$t('searchModal.loading')}</span>
							<div aria-hidden="true">
								{#each [0, 1, 2] as index (index)}
									<div class="skeleton-row">
										<span class="skeleton skeleton-lead"></span>
										<div>
											<span class="skeleton skeleton-line skeleton-line--title" style:--w="52%"></span>
											<span class="skeleton skeleton-line" style:--w="78%"></span>
										</div>
									</div>
								{/each}
							</div>
						</div>
					{:else if searchError && (!hasResults || completedQuery !== requestedSearchQuery)}
						{@render empty($t('searchModal.error'))}
					{:else if !hasResults && !showActions}
						{@render empty($t('searchModal.noMatches'), $t('searchModal.noMatchesHint'))}
					{:else}
						{#if searchError}<p class="search-status">{$t('searchModal.error')}</p>{/if}
						{#if topResult}
							<section data-testid="search-top-result">
								{@render heading($t('search.topResult'))}
								{@render result(topResult, true)}
							</section>
							{#if rankedRows.length > 1}
								{@render heading($t('search.moreResults'))}
								{#each rankedRows.slice(1) as row (row.id)}
									{@render result(row)}
								{/each}
							{/if}
							{#each searchSections as section (section.kind)}
								{@render sectionControls(section)}
							{/each}
						{:else if !isQueryMode && rankedRows.length}
							<section>
								{@render heading($t('sidebar.recent'))}
								{#each rankedRows as row (row.id)}{@render result(row)}{/each}
							</section>
						{:else}
							{#each searchSections as section (section.kind)}
								<section data-testid={`search-section-${section.kind}`}>
									{@render heading($t(section.titleKey))}
									{#each section.rows as row (row.id)}{@render result(row)}{/each}
									{@render sectionControls(section)}
								</section>
							{/each}
						{/if}
						{#if showActions}
							<section>
								{@render heading($t('search.actions'))}
								{#each ACTIONS as action (action.id)}
									<button
										type="button"
										id={searchResultElementId(action.id)}
										class="list-row list-row--option"
										class:is-active={action.id === activeRowId}
										onfocus={() => (activeRowId = action.id)}
										onpointerenter={() => (activeRowId = action.id)}
										onclick={() => activateAction(action)}
									>
										<span class="list-lead"><action.icon size={18} strokeWidth={1.75} aria-hidden="true" /></span>
										<span class="list-text"><span class="list-title">{$t(action.label)}</span></span>
									</button>
								{/each}
							</section>
						{/if}
					{/if}
				</div>

				{#if showsKeyLegend && !isSheet}
					<div class="dialog-legend" aria-label={$t('searchModal.keyboardHelp')}>
						<span><kbd class="kbd">&uarr;</kbd><kbd class="kbd">&darr;</kbd>{$t('searchModal.keyMove')}</span>
						<span><kbd class="kbd">&crarr;</kbd>{$t('searchModal.keyOpen')}</span>
						<span><kbd class="kbd">{newTabModifierLabel}</kbd><kbd class="kbd">&crarr;</kbd>{$t('searchModal.keyNewTab')}</span>
						<span><kbd class="kbd">esc</kbd>{$t('searchModal.keyClose')}</span>
					</div>
				{/if}
				{#if isQueryMode && !searchLoading && !waitingForQuery && hasResults}
					<div class="sr-only" role="status" data-testid="search-result-count">
						{resultSummary.results === 1
							? $t('searchModal.resultSummaryOne')
							: $t(resultSummary.kinds === 1 ? 'searchModal.resultSummaryOneKind' : 'searchModal.resultSummary', {
								results: resultSummary.capped ? formatScopeCount(resultSummary.results) : resultSummary.results,
								kinds: resultSummary.kinds,
							})}
					</div>
				{/if}
			</div>
		</div>
	</div>
{/if}

<style>
	.search-layer {
		z-index: var(--z-panel-dialog);
	}

	.search-layer[data-presentation="centered"] .layer-stage--top {
		align-items: flex-start;
		padding-top: min(108px, 14dvh);
	}

	.search-palette {
		--dialog-w: 640px;
	}

	.search-layer[data-presentation="centered"] .search-palette {
		max-height: calc(100dvh - min(108px, 14dvh) - var(--space-md));
	}

	.search-field {
		display: flex;
		flex: none;
		align-items: center;
		gap: 12px;
		min-height: 56px;
		padding-inline: var(--space-md);
		border-bottom: 1px solid var(--border-default);
		color: var(--icon-muted);
	}

	.search-field:focus-within {
		color: var(--accent-text);
	}

	.search-field .input--bare {
		flex: 1 1 auto;
		align-self: stretch;
		min-width: 0;
		font-size: max(1rem, var(--field-font));
	}

	.search-close {
		flex: none;
		min-width: 44px;
		min-height: 44px;
	}

	.chips--scroll {
		display: flex;
		flex: none;
		align-items: center;
		gap: 6px;
		padding: 6px var(--space-md);
		overflow-x: auto;
		scrollbar-width: none;
		overscroll-behavior-x: contain;
		border-bottom: 1px solid var(--border-default);
	}

	.search-chips .chip {
		flex: none;
		min-height: 32px;
		white-space: nowrap;
	}

	.search-chips .chip[aria-disabled="true"] {
		cursor: not-allowed;
		--chip-border: var(--border-default);
		--chip-fill: var(--soft-track);
		opacity: 0.5;
	}

	.search-chips .chip[aria-disabled="true"]::before {
		border-style: dashed;
	}

	.chips--fade {
		mask-image: linear-gradient(to right, transparent, black 10px, black calc(100% - 10px), transparent);
	}

	.chip-count {
		font-variant-numeric: tabular-nums;
		opacity: 0.8;
	}

	.search-results {
		flex: 1 1 auto;
		min-height: 0;
		padding: 6px 8px 8px;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.search-layer[data-presentation="centered"] .search-results {
		flex: 0 1 auto;
		min-height: min(280px, 42dvh);
		max-height: 520px;
	}

	.search-row {
		display: flex;
		align-items: center;
		min-width: 0;
	}

	.search-row > .list-row {
		flex: 1 1 auto;
		min-width: 0;
	}

	.search-row-title {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.search-top-snippet {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		white-space: normal;
	}

	.list-row--option {
		width: 100%;
		text-align: start;
	}

	.list-row--option.is-active {
		background: var(--surface-hover);
	}

	.search-badge {
		flex: none;
		padding: 2px 6px;
		border-radius: var(--radius-full);
		background: var(--surface-elevated);
		color: var(--text-muted);
		font-size: var(--text-2xs);
	}

	.search-highlight {
		border-radius: 2px;
		background: color-mix(in srgb, var(--accent) 16%, transparent);
		color: inherit;
		font-weight: 700;
	}

	:global(.search-thumb-play) {
		position: absolute;
		inset: 0;
		margin: auto;
		color: white;
		filter: drop-shadow(0 1px 2px #0008);
	}

	.search-source,
	.search-more {
		flex: none;
	}

	.search-status {
		padding: var(--space-sm) var(--space-md);
		color: var(--text-muted);
	}

	.dialog-legend {
		display: flex;
		flex: none;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-md);
		padding: var(--space-sm) var(--space-md);
		border-top: 1px solid var(--border-default);
		color: var(--text-muted);
		font-size: var(--text-xs);
	}

	.dialog-legend > span {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}

	.kbd {
		padding: 1px 4px;
		border: 1px solid var(--border-default);
		border-radius: 4px;
		background: var(--surface-elevated);
		color: var(--text-muted);
		font: inherit;
		font-size: var(--text-xs);
	}

	@media (pointer: coarse) {
		.search-chips .chip {
			min-height: 44px;
		}

		.dialog-legend {
			display: none;
		}
	}
</style>
