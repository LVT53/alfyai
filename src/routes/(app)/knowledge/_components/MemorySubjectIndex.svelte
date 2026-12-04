<script lang="ts">
/**
 * The Memory page once an account's labels are verified (layout C): the
 * scope, Add, the Overview row, search, and the subject index with its
 * Earlier row; an opened subject beside it on a computer, in its place on a
 * phone. A search shows today's result rows. Presentational: the view that
 * mounts it owns every read and every change (KnowledgeMemoryView).
 */
import { ChevronRight, Plus, Search, Sparkle } from "@lucide/svelte";
import { t } from "$lib/i18n";
import type {
	MemoryPage,
	MemoryRow,
	MemorySubjectEntry as Entry,
	MemorySubjectIndex,
	MemorySubjectKey,
	MemorySubjectPage,
} from "$lib/memory-types";
import { uiLanguage } from "$lib/stores/settings";
import { formatCountBadge } from "$lib/utils/format";
import MemorySubjectPane from "./MemorySubjectPane.svelte";
import { subjectWordKey } from "./memory-subject-words";
import "./memory-subjects.css";
let {
	index,
	page,
	query = $bindable(""),
	scopeValue,
	projects,
	loading,
	indexFailed,
	disabled,
	opened,
	subjectPage,
	subjectLoading,
	subjectFailed,
	onScope,
	onSearch,
	onOpen,
	onAdd,
	onMore,
	onOpenSubject,
	onCloseSubject,
	onSubjectMore,
	onOpenOverview,
}: {
	index: MemorySubjectIndex | null;
	/** Search results: today's list. */
	page: MemoryPage | null;
	query: string;
	scopeValue: string;
	projects: { id: string; name: string }[];
	loading: boolean;
	indexFailed: boolean;
	disabled: boolean;
	opened: MemorySubjectKey | null;
	subjectPage: MemorySubjectPage | null;
	subjectLoading: boolean;
	subjectFailed: boolean;
	onScope: (value: string) => void;
	onSearch: () => void;
	onOpen: (row: MemoryRow, button: HTMLButtonElement) => void;
	onAdd: () => void;
	onMore: () => void;
	onOpenSubject: (subject: MemorySubjectKey, button: HTMLButtonElement) => void;
	onCloseSubject: () => void;
	onSubjectMore: () => void;
	onOpenOverview: () => void;
} = $props();
const searching = $derived(query.trim().length > 0);
const showOpened = $derived(opened !== null && !searching);
const openedSummary = $derived(
	index?.subjects.find((item) => item.subject === opened),
);
function date(value: string) {
	const d = new Date(value);
	return Number.isNaN(d.getTime())
		? $t("memoryNew.unknownDate")
		: new Intl.DateTimeFormat($uiLanguage, { dateStyle: "medium" }).format(d);
}
function openEntry(entry: Entry, button: HTMLButtonElement) {
	onOpen(
		{
			ref: entry.ref,
			text: entry.text,
			updatedAt: entry.lastMentionedAt,
			sourceCount: 0,
		},
		button,
	);
}
</script>
<section class="memory-subjects" class:memory-subjects-has-subject={showOpened} aria-busy={loading} data-testid="memory-subjects">
 <!-- The DOM order is the order a computer draws them in (scope, search, Add, then the Overview row), so Tab follows the screen; a phone draws the same four in its own grid (memory-subjects.css). -->
 <div class="memory-subjects-top">
  <span class="select memory-scope memory-subjects-scope"><select aria-label={$t("memoryNew.space")} value={scopeValue} disabled={loading} onchange={(event) => onScope(event.currentTarget.value)}><option value="personal">{$t("memoryNew.personal")}</option>{#each projects as project (project.id)}<option value={project.id}>{project.name} · {$t("memoryNew.project")}</option>{/each}</select></span>
  <form class="search memory-subjects-search" onsubmit={(event) => { event.preventDefault(); onSearch(); }} role="search"><Search size={17} strokeWidth={1.8} aria-hidden="true"/><input class="input--bare" type="search" data-memory-search aria-label={$t("memorySubjects.search")} placeholder={$t("memorySubjects.search")} bind:value={query} oninput={onSearch}/></form>
  <button class="btn-secondary btn-sm btn-touch memory-subjects-add" type="button" data-memory-add aria-label={$t("memoryNew.add")} onclick={onAdd} {disabled}><Plus size={16} strokeWidth={1.8} aria-hidden="true"/>{$t("memorySubjects.add")}</button>
  {#if !searching && index && index.currentCount > 0}
   <div class="list-row memory-overview-row">
    <button class="list-main" type="button" data-memory-overview onclick={onOpenOverview}>
     <span class="list-lead"><Sparkle size={18} strokeWidth={1.75} aria-hidden="true"/></span>
     <span class="list-text"><span class="list-title">{$t(scopeValue === "personal" ? "memorySubjects.overviewPersonal" : "memorySubjects.overviewProject")}</span><span class="list-meta list-meta--wrap">{$t("memorySubjects.overviewHint")}</span></span>
     <ChevronRight size={16} strokeWidth={1.8} class="icon--muted" aria-hidden="true"/>
    </button>
   </div>
  {/if}
 </div>
 {#if searching}
  {#if loading && !page}<p class="memory-status" role="status">{$t("memoryNew.loading")}</p>
  {:else if page?.rows.length}
   <div class="section-head"><span class="section-title">{$t("memoryNew.remembered")}</span><span class="section-count">{formatCountBadge(page.total)}</span></div>
   <ul class="list memory-rows" data-kit>{#each page.rows as row (`${row.ref.generation}:${row.ref.rowId}`)}<li class="list-row"><button class="list-main memory-row" type="button" data-memory-row={row.ref.rowId} onclick={(event) => onOpen(row, event.currentTarget)}><span class="list-text"><span class="list-title list-title--wrap">{row.text}</span>{#if row.updatedAt}<time class="list-meta" datetime={row.updatedAt}>{date(row.updatedAt)}</time>{/if}</span><ChevronRight size={16} strokeWidth={1.8} class="memory-row-chevron icon--muted" aria-hidden="true"/></button></li>{/each}</ul>
   {#if page.nextCursor}<div class="list-more"><button type="button" class="btn-ghost btn-sm" onclick={onMore} disabled={loading}>{$t("memoryNew.more")}</button></div>{/if}
  {:else if page}
   <div class="empty empty--compact" data-kit>
    <p class="empty-title">{$t("memoryNew.noResults")}</p>
    <div class="empty-actions"><button type="button" class="btn-secondary btn-sm" onclick={() => { query = ""; onSearch(); }}>{$t("memoryNew.clearSearch")}</button></div>
   </div>
  {/if}
 {:else if !index}
  {#if indexFailed}<p class="memory-status">{$t("memoryNew.loadFailed")}</p>{:else}<p class="memory-status" role="status">{$t("memoryNew.loading")}</p>{/if}
 {:else if index.subjects.length === 0 && index.earlier.count === 0}
  <div class="empty empty--compact" data-kit><p class="empty-title">{$t("memoryNew.empty")}</p><p class="empty-text">{$t("memoryNew.emptyHelp")}</p></div>
 {:else}
  <div class="memory-subjects-body">
   <nav class="memory-subject-index" aria-label={$t("memorySubjects.subjects")}>
    {#each index.subjects as item (item.subject)}
     <div class="list-row">
      <button type="button" class="list-main memory-subject-row" aria-current={opened === item.subject ? "true" : undefined} data-memory-subject={item.subject} onclick={(event) => onOpenSubject(item.subject, event.currentTarget)}>
       <span class="list-text"><span class="list-title">{$t(subjectWordKey(item.subject))}</span><span class="list-snip clamp memory-subject-preview">{item.preview}</span></span>
       <span class="list-trail">
        {#if item.active}<span class="chip chip--status chip--accent">{$t("memorySubjects.active")}</span>{/if}
        <span class="list-time memory-subject-count"><span aria-hidden="true">{formatCountBadge(item.count)}</span><span class="sr-only">{$t("memorySubjects.entryCount", { count: item.count })}</span></span>
        <ChevronRight size={14} strokeWidth={1.8} class="icon--muted" aria-hidden="true"/>
       </span>
      </button>
     </div>
    {/each}
    {#if index.earlier.count > 0}
     <div class="list-row memory-index-earlier">
      <button type="button" class="list-main memory-earlier-row" aria-current={opened === "all" ? "true" : undefined} data-memory-subject="all" onclick={(event) => onOpenSubject("all", event.currentTarget)}>
       <ChevronRight size={14} strokeWidth={2} class="memory-earlier-caret icon--muted" aria-hidden="true"/>
       <span class="list-text"><span class="list-title">{$t("memorySubjects.earlier")} · {formatCountBadge(index.earlier.count)}</span>{#if index.earlier.preview.length}<span class="list-snip clamp memory-earlier-copy">{index.earlier.preview.join(", ")}</span>{/if}</span>
      </button>
     </div>
    {/if}
   </nav>
   {#if showOpened && opened}
    <MemorySubjectPane scope={index.scope} subject={opened} summary={openedSummary} page={subjectPage} loading={subjectLoading} failed={subjectFailed} onBack={onCloseSubject} onOpenEntry={openEntry} onMore={onSubjectMore}/>
   {/if}
  </div>
 {/if}
</section>
