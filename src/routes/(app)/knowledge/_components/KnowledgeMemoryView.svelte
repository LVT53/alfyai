<script lang="ts">
import { onMount, tick, untrack } from "svelte";
import { fly } from "svelte/transition";
import { ArrowLeft, Check, Info, TriangleAlert } from "@lucide/svelte";
import { t, type I18nKey } from "$lib/i18n";
import { projects } from "$lib/stores/projects";
import {
	fetchMemoryPage,
	fetchMemoryDetail,
	fetchMemoryOperation,
	fetchMemoryOperationByRequest,
	fetchMemorySubject,
	fetchMemorySubjectIndex,
	submitMemoryAction,
} from "$lib/client/api/memory";
import { createRepeatedRead } from "$lib/client/repeated-read";
import { ApiError } from "$lib/client/api/http";
import ErrorMessage from "$lib/components/chat/ErrorMessage.svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import type {
	MemoryAction,
	MemoryDetail as Detail,
	MemoryOperation,
	MemoryPage,
	MemoryPageLayout,
	MemoryRef,
	MemoryRow,
	MemoryScope,
	MemorySubjectIndex,
	MemorySubjectKey,
	MemorySubjectPage,
} from "$lib/memory-types";
import {
	reducedMotionAware,
	prefersReducedMotion,
	MOTION_DURATION,
	MOTION_EASE,
} from "$lib/utils/motion";
import type { MemoryVisit } from "./memory-visit";
import MemoryList from "./MemoryList.svelte";
import MemoryQuarantineReview from "./MemoryQuarantineReview.svelte";
import MemoryDetail from "./MemoryDetail.svelte";
import MemoryEditor from "./MemoryEditor.svelte";
import MemoryRemoveDialog from "./MemoryRemoveDialog.svelte";
import MemoryOverviewSheet from "./MemoryOverviewSheet.svelte";
import MemorySubjectIndexView from "./MemorySubjectIndex.svelte";
import "./memory-replacement.css";
let {
	memoryEnabled,
	layout = "list",
	initialScope,
	initialEntryId,
	initialQuery,
	onPersonalCount,
}: {
	memoryEnabled: boolean | null;
	/** The subject index once the account's labels are verified; today's list until then. */
	layout?: MemoryPageLayout;
	/** A link from search: the scope, the entry and the search to open on. Read once, when the view mounts. */
	initialScope?: MemoryScope;
	initialEntryId?: string;
	initialQuery?: string;
	onPersonalCount?: (count: number | undefined) => void;
} = $props();
const linked = untrack(() =>
	initialScope
		? { scope: initialScope, entryId: initialEntryId, query: initialQuery }
		: null,
);
let view = $state<"list" | "detail" | "edit" | "add" | "remove">("list");
let scopeValue = $state("personal");
let query = $state("");
let draft = $state("");
const scope = $derived<MemoryScope>(
	scopeValue === "personal"
		? { kind: "personal" }
		: { kind: "project", projectId: scopeValue },
);
const scopeLabel = $derived(
	scopeValue === "personal"
		? $t("memoryNew.personal")
		: ($projects.find((p) => p.id === scopeValue)?.name ??
				$t("memoryNew.project")),
);
let page = $state<MemoryPage | null>(null);
let detail = $state<Detail | null>(null);
/** A read the person waits for: the first one of a scope, a search, or More. */
let loading = $state(true);
let detailLoading = $state(false);
let operation = $state<MemoryOperation | null>(null);
let action = $state<MemoryAction | null>(null);
let pending = $state<MemoryVisit["pending"]>(null);
let submitting = $state(false);
let unknownAcknowledgement = $state(false);
/** The person's own check of a pending change; the page's own checks show nothing. */
let checking = $state(false);
let polling = false;
let polledState = "";
let staleRef = $state<MemoryRef | null>(null);
let latestDetail = $state<Detail | null>(null);
let missingLatest = $state(false);
let error = $state("");
let errorRetry = $state<(() => void) | null>(null);
let errorOwner = "";
let notice = $state("");
let backgroundErrorDismissed = $state("");
let root: HTMLElement | undefined = $state();
let alive = false;
let navigationEpoch = 0;
let submissionEpoch = -1;
let detached = $state<NonNullable<MemoryVisit["pending"]>[]>([]);
let reconcilingDetached = false;
let loadSequence = 0;
let detailSequence = 0;
let reviewSequence = 0;
let pagesLoaded = 1;
let rememberedRow = "";
let listScroll = 0;
let listAbort: AbortController | undefined;
let detailAbort: AbortController | undefined;
// The subject index (layout "subjects"): the index, the opened subject and its
// entries live here, so a detail opened from a subject comes back to it.
let subjectIndex = $state<MemorySubjectIndex | null>(null);
let indexFailed = $state(false);
let opened = $state<MemorySubjectKey | null>(null);
let subjectPage = $state<MemorySubjectPage | null>(null);
let subjectLoading = $state(false);
let subjectFailed = $state(false);
let overviewOpen = $state(false);
let indexSequence = 0;
let subjectSequence = 0;
// How many pages of the opened subject are shown: a refresh reads that many again.
let subjectPages = 1;
let indexAbort: AbortController | undefined;
let subjectAbort: AbortController | undefined;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
// The page's own repeated reads: the list, the pending change (someone is
// waiting for it, so it is asked about more often) and the detached ones.
const listRefresh = createRepeatedRead(() => refreshQuietly());
const changePoll = createRepeatedRead(() => void poll(), {
	fastest: 2000,
	slowest: 10_000,
});
const detachedPoll = createRepeatedRead(() => void reconcileDetached());
/** A background read of the list is under way; it shows nothing. */
let refreshing = false;
/** Something asked for a refresh during another read: it runs right after. */
let refreshOwed = false;
/** The last background read failed: ask again, though nothing is updating. */
let refreshFailed = false;
/** What the last read showed, to tell a change from more of the same. */
let seenState = "";
const change = reducedMotionAware(fly);
const scopeKey = (value: MemoryScope) =>
	value.kind === "personal" ? "personal" : value.projectId;
const refKey = (ref: MemoryRef) => `${scopeKey(ref.scope)}:${ref.rowId}`;
const pendingHere = $derived(
	pending !== null &&
		scopeKey(pending.scope) === scopeValue &&
		(view === "list" ||
			pending.rowId === detail?.row.ref.rowId ||
			(pending.kind === "add" && view === "add")),
);
const busy = $derived(
	submitting ||
		unknownAcknowledgement ||
		operation?.status === "queued" ||
		operation?.status === "working",
);
const editorBusy = $derived(pendingHere && busy);
const stale = $derived(
	staleRef !== null &&
		detail !== null &&
		refKey(staleRef) === refKey(detail.row.ref) &&
		view !== "list",
);
const excludedHere = $derived(
	pendingHere && Boolean(operation?.exclusionAcknowledged),
);
const isUpdating = (value: MemoryPage | null) =>
	value?.status === "queued" || value?.status === "working";
/**
 * The updating line shows once the work has lasted `UPDATING_AFTER`, a little
 * more than the time to the second read, so a short job never shows it, and it
 * then stays at least `UPDATING_FOR`. It goes at once with its scope and gives
 * way at once to a failure.
 */
const UPDATING_AFTER = 4000;
const UPDATING_FOR = 4000;
const updating = $derived(isUpdating(page));
const updateEnded = $derived(page?.status === "ready");
let updatingShown = $state(false);
let updatingSince = 0;
$effect(() => {
	const next = updating;
	const lingers = updateEnded;
	if (next === untrack(() => updatingShown)) return;
	const show = () => {
		updatingShown = next;
		updatingSince = Date.now();
	};
	if (!next && !lingers) {
		show();
		return;
	}
	const timer = setTimeout(
		show,
		next ? UPDATING_AFTER : updatingSince + UPDATING_FOR - Date.now(),
	);
	return () => clearTimeout(timer);
});
const memoryOff = $derived(memoryEnabled === false || page?.status === "off");
const disabled = $derived(
	!page || memoryOff || page.authority !== "hindsight" || busy,
);
const retryMutation = () => void send(true);
function fail(key: I18nKey, retry: (() => void) | null, owner = "view") {
	error = $t(key);
	errorRetry = retry;
	errorOwner = owner;
}
function clearError(owner?: string) {
	if (!owner || owner === errorOwner) {
		error = "";
		errorRetry = null;
		errorOwner = "";
	}
}
function isAbort(value: unknown) {
	return value instanceof Error && value.name === "AbortError";
}
function scroller() {
	return (
		root?.closest<HTMLElement>('[data-testid="knowledge-scroller"]') ?? null
	);
}
function invalidateNavigation() {
	navigationEpoch++;
	detailSequence++;
	reviewSequence++;
	detailAbort?.abort();
	detailLoading = false;
	latestDetail = null;
	missingLatest = false;
}
async function setView(next: typeof view, focus = true) {
	invalidateNavigation();
	view = next;
	clearError();
	await tick();
	if (!alive || !focus) return;
	const target =
		root?.querySelector<HTMLElement>("[data-memory-heading]") ??
		root?.querySelector<HTMLElement>("textarea,.memory-back");
	target?.focus({ preventScroll: true });
	if (next !== "list")
		root?.scrollIntoView?.({
			block: "start",
			behavior: prefersReducedMotion() ? "instant" : "smooth",
		});
}
function resetRecordFeedback() {
	staleRef = null;
	latestDetail = null;
	missingLatest = false;
	clearError();
}
function activeRead(epoch: number, key: string) {
	return alive && epoch === navigationEpoch && key === scopeValue;
}
function accessLost(cause: unknown) {
	return cause instanceof ApiError && [401, 403, 404].includes(cause.status);
}
function discardScopeContent() {
	invalidateNavigation();
	page = null;
	detail = null;
	draft = "";
	view = "list";
	resetRecordFeedback();
}
/**
 * Asks again while Memory updates, or after a background read that failed. An
 * update that failed waits for the person, so nothing is asked then.
 */
function scheduleBackground() {
	listRefresh.stop();
	if (!alive || !page) return;
	const state = `${scopeValue}:${page.status}:${page.generation}:${page.total}`;
	const changed = state !== seenState;
	seenState = state;
	if (isUpdating(page) || (refreshFailed && page.status === "ready"))
		listRefresh.plan(changed);
}
/**
 * Reads what is shown again without the person noticing: nothing is disabled,
 * dimmed or cleared, and a read they asked for is never cut short. `asked` is
 * for a refresh that follows something they did: it is owed when another read
 * is under way, and it says so when it fails.
 */
function refreshQuietly(asked = false) {
	if (!alive) return;
	if (loading || refreshing) refreshOwed ||= asked;
	// With nothing shown yet there is nothing to keep still.
	else void load("refresh", page ? (asked ? "asked" : "quiet") : "shown");
}
function forgetSubject() {
	subjectSequence++;
	subjectAbort?.abort();
	opened = null;
	subjectPage = null;
	subjectPages = 1;
	subjectLoading = false;
	subjectFailed = false;
}
/** A read that meets a stale page restarts from the top at most this many times. */
const SUBJECT_RESTARTS = 2;
/**
 * Reads the opened subject: its first `pages` pages from the top (opening it, or
 * reading it again after Memory moved on), or, with a `cursor`, the one page
 * after those shown. A read lands as a whole, so a failed one leaves what is
 * shown as it was.
 */
async function loadSubjectPage(
	subject: MemorySubjectKey,
	options: {
		cursor?: string;
		pages?: number;
		restarts?: number;
		/** A background refresh: what is shown stays as it is until it lands. */
		quiet?: boolean;
	} = {},
) {
	const { cursor, pages = 1, restarts = 0, quiet = false } = options;
	const seq = ++subjectSequence;
	const key = scopeValue;
	subjectAbort?.abort();
	const abort = new AbortController();
	subjectAbort = abort;
	if (!quiet) {
		subjectLoading = true;
		subjectFailed = false;
	}
	const read = (after?: string) =>
		fetchMemorySubject(
			{
				scope,
				subject,
				state: subject === "all" ? "earlier" : "current",
				...(after ? { cursor: after } : {}),
			},
			abort.signal,
		);
	const current = () => alive && seq === subjectSequence && key === scopeValue;
	try {
		let result = await read(cursor);
		if (!current()) return;
		let entries =
			cursor && subjectPage
				? [...subjectPage.entries, ...result.entries]
				: result.entries;
		let count = cursor ? subjectPages + 1 : 1;
		while (!cursor && count < pages && result.nextCursor) {
			result = await read(result.nextCursor);
			if (!current()) return;
			entries = [...entries, ...result.entries];
			count++;
		}
		subjectPage = { ...result, entries };
		subjectPages = count;
		subjectFailed = false;
	} catch (cause) {
		if (isAbort(cause) || !current()) return;
		// Memory changed between pages: read again from the top, as many pages
		// as the person had, and the one they asked for.
		if (
			(cursor || pages > 1) &&
			restarts < SUBJECT_RESTARTS &&
			cause instanceof ApiError &&
			cause.status === 409
		)
			await loadSubjectPage(subject, {
				pages: cursor ? subjectPages + 1 : pages,
				restarts: restarts + 1,
				quiet,
			});
		else if (quiet) refreshFailed = true;
		else subjectFailed = true;
	} finally {
		if (seq === subjectSequence) subjectLoading = false;
	}
}
/**
 * A refresh keeps what the person has loaded of the opened subject. It reads
 * the subject again only when Memory changed under it (a new generation, which
 * also ends the pages' cursors), and then as many pages as they had. A read the
 * person asked for, opening the subject or More, is never cut short.
 */
async function refreshOpenedSubject(next: MemorySubjectIndex) {
	if (!opened || subjectLoading) return;
	if (subjectPage?.generation === next.generation) return;
	await loadSubjectPage(
		opened,
		subjectPage ? { pages: subjectPages, quiet: true } : {},
	);
}
/** The subject index and the opened subject, read again with the list. */
async function loadSubjects() {
	if (layout !== "subjects") return;
	const seq = ++indexSequence;
	const key = scopeValue;
	indexAbort?.abort();
	indexAbort = new AbortController();
	try {
		const next = await fetchMemorySubjectIndex(scope, indexAbort.signal);
		if (!alive || seq !== indexSequence || key !== scopeValue) return;
		subjectIndex = next;
		if (next.scope.kind === "personal") {
			onPersonalCount?.(
				next.authority === "hindsight" || next.status === "off"
					? next.currentCount + next.earlier.count
					: undefined,
			);
		}
		indexFailed = false;
		await refreshOpenedSubject(next);
	} catch (cause) {
		if (isAbort(cause) || !alive || seq !== indexSequence) return;
		if (accessLost(cause)) subjectIndex = null;
		else refreshFailed = true;
		indexFailed = true;
	}
}
async function openSubject(subject: MemorySubjectKey) {
	opened = subject;
	subjectPage = null;
	void loadSubjectPage(subject);
	await tick();
	const heading = root?.querySelector<HTMLElement>(
		"[data-memory-subject-heading]",
	);
	heading?.focus({ preventScroll: true });
	heading?.scrollIntoView?.({
		block: "nearest",
		behavior: prefersReducedMotion() ? "instant" : "smooth",
	});
}
async function closeSubject() {
	const subject = opened;
	forgetSubject();
	await tick();
	if (subject)
		root
			?.querySelector<HTMLButtonElement>(
				`[data-memory-subject="${CSS.escape(subject)}"]`,
			)
			?.focus();
}
/** The next read waits for all of this one, the subject index included. */
async function planNextRead(seq: number, subjects?: Promise<void>) {
	await subjects;
	if (seq !== loadSequence) return;
	refreshing = false;
	if (refreshOwed) {
		refreshOwed = false;
		refreshQuietly(true);
	} else scheduleBackground();
}
/**
 * Reads the list. `shown` is a read the person waits for; a `quiet` one runs
 * behind what they are looking at and an `asked` one does too, but says when it
 * fails (see `refreshQuietly`).
 */
async function load(
	mode: "replace" | "more" | "refresh" = "replace",
	manner: "shown" | "quiet" | "asked" = "shown",
) {
	listRefresh.stop();
	refreshFailed = false;
	// A search shows today's rows, not the index: it is read again when the
	// search is cleared.
	const subjects =
		mode !== "more" && !query.trim() ? loadSubjects() : undefined;
	const seq = ++loadSequence;
	const requestedScope = scope;
	const requestedQuery = query;
	const requestedKey = scopeValue;
	listAbort?.abort();
	listAbort = new AbortController();
	if (manner === "shown") {
		loading = true;
		listRefresh.quicken();
	} else refreshing = true;
	const wanted = mode === "refresh" ? pagesLoaded : 1;
	const base = mode === "more" ? page : null;
	const firstCursor = base?.nextCursor;
	try {
		let result = await fetchMemoryPage(
			{
				scope: requestedScope,
				query: requestedQuery,
				...(firstCursor ? { cursor: firstCursor } : {}),
			},
			listAbort.signal,
		);
		if (
			!alive ||
			seq !== loadSequence ||
			requestedKey !== scopeValue ||
			requestedQuery !== query
		)
			return;
		if (base && base.generation !== result.generation) {
			void load("refresh");
			return;
		}
		let rows = base ? [...base.rows, ...result.rows] : result.rows;
		let count = mode === "more" ? pagesLoaded + 1 : 1;
		while (mode === "refresh" && count < wanted && result.nextCursor) {
			const next = await fetchMemoryPage(
				{
					scope: requestedScope,
					query: requestedQuery,
					cursor: result.nextCursor,
				},
				listAbort.signal,
			);
			if (!alive || seq !== loadSequence) return;
			if (next.generation !== result.generation)
				throw new Error("Memory changed while paging");
			rows = [...rows, ...next.rows];
			result = next;
			count++;
		}
		if (!alive || seq !== loadSequence) return;
		page = { ...result, rows };
		if (requestedScope.kind === "personal" && !requestedQuery.trim()) {
			onPersonalCount?.(
				result.authority === "hindsight" || result.status === "off"
					? result.total
					: undefined,
			);
		}
		pagesLoaded = count;
		clearError("list");
	} catch (cause) {
		if (!isAbort(cause) && alive && seq === loadSequence) {
			refreshFailed = true;
			if (accessLost(cause)) discardScopeContent();
			if (manner !== "quiet" || !page)
				fail("memoryNew.loadFailed", () => void load(mode), "list");
		}
	} finally {
		if (seq === loadSequence) loading = false;
	}
	void planNextRead(seq, subjects);
}
function search() {
	clearTimeout(searchTimer);
	searchTimer = setTimeout(() => void load(), 180);
}
function selectScope(value: string) {
	invalidateNavigation();
	scopeValue = value;
	query = "";
	page = null;
	subjectIndex = null;
	forgetSubject();
	pagesLoaded = 1;
	notice = "";
	resetRecordFeedback();
	void load();
}
async function open(
	row: MemoryRow,
	button?: HTMLButtonElement,
	refresh = false,
) {
	if (button) {
		rememberedRow = row.ref.rowId;
		listScroll = scroller()?.scrollTop ?? 0;
	}
	const epoch = navigationEpoch;
	const key = scopeValue;
	const seq = ++detailSequence;
	detailAbort?.abort();
	detailAbort = new AbortController();
	if (!refresh) detailLoading = true;
	try {
		const result = await fetchMemoryDetail(row.ref, detailAbort.signal);
		if (!activeRead(epoch, key) || seq !== detailSequence) return;
		detail = result;
		if (!refresh) {
			resetRecordFeedback();
			await setView("detail");
		}
	} catch (cause) {
		if (isAbort(cause) || !activeRead(epoch, key) || seq !== detailSequence)
			return;
		if (accessLost(cause)) {
			discardScopeContent();
			fail("memoryNew.unavailable", () => refreshQuietly(true));
			return;
		}
		if (
			cause instanceof ApiError &&
			(cause.status === 404 || cause.status === 409)
		) {
			if (refresh && detail) {
				staleRef = detail.row.ref;
				if (cause.status === 404) {
					detail = null;
					await setView("list");
				}
			}
			fail(
				cause.status === 409 ? "memoryNew.stale" : "memoryNew.unavailable",
				() => refreshQuietly(true),
			);
			refreshQuietly(true);
		} else if (!refresh) fail("memoryNew.loadFailed", () => void open(row));
	} finally {
		if (seq === detailSequence) detailLoading = false;
	}
}
function restoreListFocus(preferred: "row" | "add" | "search" = "row") {
	const scrollContainer = scroller();
	if (scrollContainer) scrollContainer.scrollTop = listScroll;
	const target =
		preferred === "row" && rememberedRow
			? root?.querySelector<HTMLButtonElement>(
					`[data-memory-row="${CSS.escape(rememberedRow)}"]`,
				)
			: preferred === "add"
				? root?.querySelector<HTMLButtonElement>("[data-memory-add]:enabled")
				: null;
	if (target) target.focus({ preventScroll: true });
	else {
		// An opened subject is a screen of its own on a phone and hides the
		// search: its heading is where the person was, and a place everywhere.
		const place =
			layout === "subjects" && opened && !query.trim()
				? root?.querySelector<HTMLElement>("[data-memory-subject-heading]")
				: null;
		if (place) place.focus({ preventScroll: true });
		else root?.querySelector<HTMLInputElement>("[data-memory-search]")?.focus();
	}
}
async function back(preferred: "row" | "search" = "row") {
	const target = view === "add" ? "add" : missingLatest ? "search" : preferred;
	const switching = setView("list", false);
	const epoch = navigationEpoch;
	resetRecordFeedback();
	await switching;
	if (alive && epoch === navigationEpoch) restoreListFocus(target);
}
function clearSettledIntent() {
	if (!busy) {
		operation = null;
		action = null;
		pending = null;
		unknownAcknowledgement = false;
	}
}
function startEdit() {
	if (!detail || disabled || excludedHere) return;
	clearSettledIntent();
	draft = detail.row.text;
	resetRecordFeedback();
	void setView("edit");
}
function startAdd() {
	if (disabled) return;
	listScroll = scroller()?.scrollTop ?? 0;
	clearSettledIntent();
	draft = "";
	detail = null;
	resetRecordFeedback();
	void setView("add");
}
function startRemove() {
	if (disabled || excludedHere) return;
	clearSettledIntent();
	resetRecordFeedback();
	void setView("remove");
}
function draftChanged(value: string) {
	if (
		!busy &&
		action &&
		action.kind !== "remove" &&
		action.text !== value.trim()
	) {
		clearSettledIntent();
		clearError();
	}
}
async function findCurrentRow(
	ref: MemoryRef,
	valid: () => boolean,
): Promise<MemoryRow | null> {
	let cursor: string | undefined;
	let generation: string | undefined;
	const seen = new Set<string>();
	do {
		const result = await fetchMemoryPage({
			scope: ref.scope,
			...(cursor ? { cursor } : {}),
		});
		if (!valid()) return null;
		if (generation && generation !== result.generation)
			throw new Error("Memory changed while paging");
		generation = result.generation;
		const found = result.rows.find((row) => row.ref.rowId === ref.rowId);
		if (found) return found;
		cursor = result.nextCursor ?? undefined;
		if (cursor && seen.has(cursor)) throw new Error("Invalid memory cursor");
		if (cursor) seen.add(cursor);
	} while (cursor);
	return null;
}
async function checkLatest() {
	if (!staleRef || !detail) return;
	const ref = staleRef;
	const epoch = navigationEpoch;
	const key = scopeValue;
	const seq = ++reviewSequence;
	const valid = () =>
		activeRead(epoch, key) &&
		seq === reviewSequence &&
		staleRef !== null &&
		refKey(staleRef) === refKey(ref);
	detailLoading = true;
	missingLatest = false;
	try {
		const row = await findCurrentRow(ref, valid);
		if (!valid()) return;
		if (!row) {
			missingLatest = true;
			return;
		}
		const next = await fetchMemoryDetail(row.ref);
		if (!valid()) return;
		latestDetail = next;
		clearError();
	} catch {
		if (valid()) fail("memoryNew.loadFailed", () => void checkLatest());
	} finally {
		if (valid()) detailLoading = false;
	}
}
function continueEditing() {
	if (!latestDetail) return;
	detail = latestDetail;
	staleRef = null;
	latestDetail = null;
	clearSettledIntent();
	clearError();
}
function schedulePoll() {
	// A poll under way plans the next one itself, when it has ended.
	if (polling) return;
	changePoll.stop();
	if (!alive || !pending || !(busy || operation?.cleanupPending)) return;
	const state = `${pending.requestId}:${operation?.status}:${operation?.cleanupPending}`;
	changePoll.plan(state !== polledState);
	polledState = state;
}
async function settle(result: MemoryOperation, showCompletion = true) {
	if (!alive) return;
	unknownAcknowledgement = false;
	operation = result;
	if (pending) pending = { ...pending, operationId: result.id };
	clearError("operation");
	if (result.status === "queued" || result.status === "working") {
		schedulePoll();
		return;
	}
	if (result.status === "stale") {
		if (action && action.kind !== "add") staleRef = action.ref;
		fail("memoryNew.stale", null, "operation");
		return;
	}
	if (result.status === "failed") {
		if (pendingHere)
			fail(
				pending?.kind === "remove"
					? result.exclusionAcknowledged
						? "memoryNew.excluded"
						: "memoryNew.removeFailed"
					: "memoryNew.saveFailed",
				result.retryable && action ? retryMutation : null,
				"operation",
			);
		if (result.exclusionAcknowledged) refreshQuietly(true);
		schedulePoll();
		return;
	}
	const completed = pending;
	const relevant = pendingHere && submissionEpoch === navigationEpoch;
	if (!result.cleanupPending) {
		pending = null;
		action = null;
		operation = null;
		changePoll.stop();
	}
	notice = relevant
		? $t(completed?.kind === "remove" ? "memoryNew.removed" : "memoryNew.saved")
		: notice;
	const epoch = navigationEpoch;
	refreshQuietly(true);
	if (!showCompletion || !relevant || !activeRead(epoch, scopeValue)) return;
	// Leave the editor before fetching the accepted detail: a failed refresh must
	// never leave Save pointing at an already completed action.
	if (completed?.kind === "remove") {
		detail = null;
		await back("search");
	} else {
		await back();
		if (result.ref)
			await open({ ref: result.ref, text: "", updatedAt: "", sourceCount: 0 });
	}
	schedulePoll();
}
async function poll() {
	if (!pending || !alive || polling) return;
	polling = true;
	const identity = pending.requestId;
	try {
		const result = pending.operationId
			? await fetchMemoryOperation(pending.operationId)
			: await fetchMemoryOperationByRequest(identity);
		if (!alive || pending?.requestId !== identity) return;
		await settle(result);
	} catch (cause) {
		if (!alive || pending?.requestId !== identity) return;
		fail("memoryNew.statusUnknown", () => void recheck(), "operation");
		if (
			cause instanceof ApiError &&
			cause.status === 404 &&
			action &&
			unknownAcknowledgement
		) {
			/* Not accepted yet: replay is explicit, with the same request id. */
		}
	} finally {
		polling = false;
		schedulePoll();
	}
}
async function recheck() {
	changePoll.quicken();
	if (unknownAcknowledgement && action && !memoryOff) {
		await send(true);
		return;
	}
	checking = true;
	try {
		await poll();
	} finally {
		checking = false;
	}
}
async function send(retry = false) {
	if (submitting || memoryOff) return;
	if (!retry) {
		if (disabled || stale) return;
		const same =
			action && (action.kind === "remove" || action.text === draft.trim());
		if (!same) {
			action =
				view === "add"
					? {
							kind: "add",
							scope,
							text: draft.trim(),
							requestId: crypto.randomUUID(),
						}
					: detail
						? view === "remove"
							? {
									kind: "remove",
									ref: detail.row.ref,
									requestId: crypto.randomUUID(),
								}
							: {
									kind: "edit",
									ref: detail.row.ref,
									text: draft.trim(),
									requestId: crypto.randomUUID(),
								}
						: null;
		}
	}
	if (!action) return;
	const submitted = action;
	pending = {
		requestId: submitted.requestId,
		operationId: null,
		kind: submitted.kind,
		scope: submitted.kind === "add" ? submitted.scope : submitted.ref.scope,
		rowId: submitted.kind === "add" ? null : submitted.ref.rowId,
	};
	submitting = true;
	submissionEpoch = navigationEpoch;
	clearError();
	try {
		const result = await submitMemoryAction(submitted);
		if (!alive) return;
		submitting = false;
		await settle(result);
	} catch (cause) {
		if (!alive) return;
		submitting = false;
		if (
			cause instanceof ApiError &&
			cause.status >= 400 &&
			cause.status < 500 &&
			cause.status !== 408 &&
			cause.status !== 429
		) {
			unknownAcknowledgement = false;
			if (cause.status === 409 && submitted.kind !== "add") {
				staleRef = submitted.ref;
				fail("memoryNew.stale", null, "operation");
			} else {
				operation = null;
				pending = null;
				action = null;
				fail(
					submitted.kind === "remove"
						? "memoryNew.removeFailed"
						: "memoryNew.saveFailed",
					null,
					"operation",
				);
			}
		} else {
			unknownAcknowledgement = true;
			fail("memoryNew.statusUnknown", () => void recheck(), "operation");
			schedulePoll();
		}
	} finally {
		submitting = false;
	}
}
async function reconcileDetached() {
	if (reconcilingDetached) return;
	reconcilingDetached = true;
	detachedPoll.stop();
	const before = detached.length;
	try {
		for (const request of [...detached]) {
			try {
				const result = request.operationId
					? await fetchMemoryOperation(request.operationId)
					: await fetchMemoryOperationByRequest(request.requestId);
				if (!alive) return;
				if (
					result.status !== "queued" &&
					result.status !== "working" &&
					!result.cleanupPending
				) {
					detached = detached.filter(
						(item) => item.requestId !== request.requestId,
					);
					if (scopeKey(request.scope) === scopeValue) refreshQuietly(true);
				} else
					detached = detached.map((item) =>
						item.requestId === request.requestId
							? { ...item, operationId: result.id }
							: item,
					);
			} catch {
				/* Lookup failure, including 404, is not proof of nonapplication. */
			}
		}
	} finally {
		reconcilingDetached = false;
		if (alive && detached.length) detachedPoll.plan(detached.length !== before);
	}
}
// `view` changes while `open` awaits; a function reads it afresh where a
// comparison would be narrowed to the last thing this function assigned.
const detailIsOpen = () => view === "detail";
/**
 * Opens what a link from search names: that entry's detail, found wherever it
 * sits in the scope's list, or, when the entry has changed since (no such row
 * now), the scope's list with the search filled in. The same code runs when the
 * view mounts with a link and when another link arrives while it is showing.
 */
export async function openLink(link: {
	scope: MemoryScope;
	entryId?: string | null;
	query?: string;
}) {
	invalidateNavigation();
	const epoch = navigationEpoch;
	clearTimeout(searchTimer);
	page = null;
	detail = null;
	draft = "";
	notice = "";
	resetRecordFeedback();
	if (scopeKey(link.scope) !== scopeValue) subjectIndex = null;
	forgetSubject();
	scopeValue = scopeKey(link.scope);
	query = "";
	pagesLoaded = 1;
	view = "list";
	if (!alive) return;
	if (link.entryId) {
		let found: MemoryRow | null = null;
		try {
			found = await findCurrentRow(
				{ scope: link.scope, generation: "", rowId: link.entryId },
				() => alive && epoch === navigationEpoch,
			);
		} catch {
			// Not finding the row is the same as the row having changed.
		}
		if (!alive || epoch !== navigationEpoch) return;
		if (found) {
			// The list is read behind the detail, for Back.
			void load();
			await open(found);
			if (!alive || epoch !== navigationEpoch || detailIsOpen()) return;
		}
	}
	query = link.query ?? "";
	await load();
}
export function capture(): MemoryVisit {
	return {
		scopeValue,
		subject: opened,
		detached: [...detached],
		query,
		pages: pagesLoaded,
		rowId: rememberedRow,
		scrollTop:
			view === "list" ? (scroller()?.scrollTop ?? listScroll) : listScroll,
		pending:
			pending && (busy || operation?.cleanupPending) ? { ...pending } : null,
	};
}
export async function restore(value: MemoryVisit) {
	invalidateNavigation();
	const epoch = navigationEpoch;
	page = null;
	detail = null;
	draft = "";
	resetRecordFeedback();
	if (value.scopeValue !== scopeValue) subjectIndex = null;
	forgetSubject();
	scopeValue = value.scopeValue;
	opened = (value.subject as MemorySubjectKey | null | undefined) ?? null;
	query = value.query;
	pagesLoaded = Math.max(1, value.pages);
	rememberedRow = value.rowId;
	listScroll = value.scrollTop;
	detached = [
		...(value.detached ?? []),
		...(value.pending ? [value.pending] : []),
	];
	pending = null;
	operation = null;
	action = null;
	unknownAcknowledgement = Boolean(pending);
	view = "list";
	if (!alive) return;
	await load("refresh");
	await tick();
	if (!alive || epoch !== navigationEpoch) return;
	if (rememberedRow) restoreListFocus();
	else {
		const scrollContainer = scroller();
		if (scrollContainer) scrollContainer.scrollTop = listScroll;
	}
	if (pending) void poll();
	if (detached.length) void reconcileDetached();
}
onMount(() => {
	alive = true;
	if (linked) void openLink(linked);
	else void load();
	if (pending) void poll();
	if (detached.length) void reconcileDetached();
	const refresh = () => {
		listRefresh.quicken();
		changePoll.quicken();
		detachedPoll.quicken();
		refreshQuietly();
		if (pending) void poll();
		if (detached.length) void reconcileDetached();
		if (view === "detail" && detail) void open(detail.row, undefined, true);
	};
	const shownOrHidden = () => {
		if (!document.hidden) return refresh();
		listRefresh.stop();
		changePoll.stop();
		detachedPoll.stop();
	};
	window.addEventListener("focus", refresh);
	document.addEventListener("visibilitychange", shownOrHidden);
	return () => {
		alive = false;
		invalidateNavigation();
		loadSequence++;
		listAbort?.abort();
		indexSequence++;
		indexAbort?.abort();
		subjectSequence++;
		subjectAbort?.abort();
		clearTimeout(searchTimer);
		changePoll.stop();
		listRefresh.stop();
		detachedPoll.stop();
		window.removeEventListener("focus", refresh);
		document.removeEventListener("visibilitychange", shownOrHidden);
	};
});
</script>
{#snippet noticeInfo()}<Info size={18} strokeWidth={1.8} aria-hidden="true" />{/snippet}
{#snippet noticeWarning()}<TriangleAlert size={18} strokeWidth={1.8} aria-hidden="true" />{/snippet}
<section class="memory-replacement" bind:this={root} data-testid="memory-replacement">
 <div class="sr-only" role="status" aria-live="polite">{notice}</div>
 {#if error}<ErrorMessage {error} canRetry={errorRetry!==null&&(!memoryOff||errorRetry!==retryMutation)} onRetry={()=>errorRetry?.()} onClose={()=>clearError()}/>{/if}
 {#if memoryOff}
  <div class="memory-notice-slot">
   <Notice shape="inline" role="status" testId="memory-off-notice" title={$t('memoryNew.off')} text={$t('memoryNew.offHelp')} icon={noticeInfo} />
  </div>
 {:else if page?.authority==='preparing'}
  <div class="memory-notice-slot">
   <Notice shape="inline" role="status" testId="memory-preparing-notice" title={$t('memoryNew.preparing')} text={$t('memoryNew.preparingHelp')} icon={noticeInfo} />
  </div>
 {:else if page?.authority==='legacy'}
  <div class="memory-notice-slot">
   <Notice shape="inline" role="status" testId={page.migrationExcluded ? 'memory-excluded-notice' : 'memory-legacy-notice'} title={$t(page.migrationExcluded ? 'memoryNew.keptOut' : 'memoryNew.legacy')} text={$t(page.migrationExcluded ? 'memoryNew.keptOutHelp' : 'memoryNew.legacyHelp')} icon={noticeInfo} />
  </div>
 {/if}
  {#if detached.length}<p class="memory-status" role="status">{$t("memoryNew.statusUnknown")}<button class="btn-ghost btn-sm btn-touch" onclick={()=>void reconcileDetached()}>{$t("memoryNew.checkStatus")}</button></p>{/if}
  {#if pendingHere&&busy}<p class="memory-status" role="status">{$t('memoryNew.pending')}<button type="button" class="btn-ghost btn-sm btn-touch" onclick={()=>void recheck()} disabled={checking||submitting}>{$t('memoryNew.checkStatus')}</button></p>{:else if pendingHere&&operation?.exclusionAcknowledged&&operation.cleanupPending}<p class="memory-status" role="status">{$t('memoryNew.excluded')}</p>{/if}
 {#if detailLoading}<p class="memory-status" role="status">{$t('memoryNew.loading')}</p>{/if}
  {#if stale}
   <div class="memory-notice-slot">
    <Notice shape="inline" role="status" tone="warning" testId="memory-stale-notice" title={$t('memoryNew.stale')} text={!latestDetail && missingLatest ? $t('memoryNew.identityChanged') : ''} icon={noticeWarning}>
     {#if latestDetail}
      <blockquote class="memory-note-quote">{latestDetail.row.text}</blockquote>
      <div class="memory-note-actions">
       <button type="button" class="btn-secondary btn-sm btn-touch" onclick={continueEditing}>{$t('memoryNew.continueEditing')}</button>
      </div>
     {:else if missingLatest}
      <div class="memory-note-actions">
       <button type="button" class="btn-secondary btn-sm btn-touch" onclick={()=>void back()}>{$t("memoryNew.back")}</button>
      </div>
     {:else}
      <div class="memory-note-actions">
       <button type="button" class="btn-secondary btn-sm btn-touch" onclick={()=>void checkLatest()} disabled={detailLoading}>{$t('memoryNew.reviewLatest')}</button>
      </div>
     {/if}
    </Notice>
   </div>
  {/if}
 {#key view}<div in:change={{x:view==='list'?-8:8,duration:MOTION_DURATION.standard,easing:MOTION_EASE.out}}>
 {#if view==='list'}
  {#if layout==='subjects'}<h2 class="sr-only" tabindex="-1" data-memory-heading>{$t('memoryNew.title')}</h2>{:else}<header class="memory-heading"><h2 tabindex="-1" data-memory-heading>{$t('memoryNew.title')}</h2><p class="memory-description">{$t('memoryNew.intro')}</p></header>{/if}
  <!-- The region stays and its line comes and goes, so a screen reader hears the line once and never a refresh. -->
  <div role="status">{#if updatingShown}<p class="memory-status">{$t('memoryNew.updating')} {$t('memoryNew.updatingHelp')}</p>{/if}</div>
  {#if page?.status==='failed'&&backgroundErrorDismissed!==`${scopeValue}:${page.generation}`}<ErrorMessage error={$t('memoryNew.backgroundFailed')} canRetry={false} onRetry={()=>{}} onClose={()=>backgroundErrorDismissed=`${scopeValue}:${page?.generation}`}/>{/if}
  <MemoryQuarantineReview projects={$projects} {memoryOff} preparing={page?.authority === "preparing"} onKeep={() => refreshQuietly(true)}/>
  {#if layout==='subjects'}<MemorySubjectIndexView index={subjectIndex} {page} bind:query {scopeValue} projects={$projects} {loading} {indexFailed} {disabled} {opened} {subjectPage} {subjectLoading} {subjectFailed} onScope={selectScope} onSearch={search} onOpen={open} onAdd={startAdd} onMore={()=>void load("more")} onOpenSubject={(subject)=>void openSubject(subject)} onCloseSubject={()=>void closeSubject()} onSubjectMore={()=>{if(opened&&subjectPage?.nextCursor)void loadSubjectPage(opened,{cursor:subjectPage.nextCursor});}} onOpenOverview={()=>overviewOpen=true}/>
  {:else}<MemoryList {page} bind:query {scopeValue} projects={$projects} {loading} {disabled} busy={false} onScope={selectScope} onSearch={search} onOpen={open} onAdd={startAdd} onMore={()=>void load("more")}/>{/if}
  {#if notice}<p class="memory-status"><Check size={15} strokeWidth={1.8} aria-hidden="true"/>{notice}</p>{/if}
 {:else}
  <button type="button" class="btn-ghost memory-back" onclick={()=>void back()}><ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true"/>{$t('memoryNew.back')}</button>
  {#if view==='detail'&&detail}<MemoryDetail {detail} {scopeLabel} disabled={disabled||stale||excludedHere} onEdit={startEdit} onRemove={startRemove}/>
  {:else if view==='edit'||view==='add'}<MemoryEditor bind:draft savedText={view==='edit'?(detail?.row.text??null):null} {scopeLabel} busy={editorBusy} disabled={disabled||stale} onDraftChange={draftChanged} onSave={()=>void send()} onCancel={()=>{if(view==='add')void back();else void setView('detail');}}/>
  {:else if view==='remove'&&detail}<MemoryRemoveDialog text={detail.row.text} {scopeLabel} busy={editorBusy} disabled={disabled||stale||excludedHere} onRemove={()=>void send()} onCancel={()=>void setView('detail')}/>{/if}
 {/if}</div>{/key}
 {#if overviewOpen&&layout==='subjects'}<MemoryOverviewSheet {scope} title={$t(scope.kind==='personal'?'memorySubjects.overviewPersonal':'memorySubjects.overviewProject')} onClose={()=>overviewOpen=false}/>{/if}
</section>
