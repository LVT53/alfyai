<script lang="ts">
import { ChevronRight, Plus, Search } from "@lucide/svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";
import { formatCountBadge } from "$lib/utils/format";
import type { MemoryPage, MemoryRow } from "$lib/memory-types";
let {
	page,
	query = $bindable(""),
	scopeValue,
	projects,
	loading,
	busy,
	disabled,
	onScope,
	onSearch,
	onOpen,
	onAdd,
	onMore,
}: {
	page: MemoryPage | null;
	query: string;
	scopeValue: string;
	projects: { id: string; name: string }[];
	loading: boolean;
	busy: boolean;
	disabled: boolean;
	onScope: (value: string) => void;
	onSearch: () => void;
	onOpen: (row: MemoryRow, button: HTMLButtonElement) => void;
	onAdd: () => void;
	onMore: () => void;
} = $props();
function date(value: string) {
	const d = new Date(value);
	return Number.isNaN(d.getTime())
		? $t("memoryNew.unknownDate")
		: new Intl.DateTimeFormat($uiLanguage, { dateStyle: "medium" }).format(d);
}
</script>
<section aria-busy={loading} data-testid="memory-list">
 <header class="memory-list-head">
  <div class="memory-scope-copy"><span class="select memory-scope"><select aria-label={$t('memoryNew.space')} value={scopeValue} disabled={loading||busy} onchange={event=>onScope(event.currentTarget.value)}><option value="personal">{$t('memoryNew.personal')}</option>{#each projects as project (project.id)}<option value={project.id}>{project.name} · {$t('memoryNew.project')}</option>{/each}</select></span><p class="memory-description">{$t(scopeValue==='personal'?'memoryNew.personalHelp':'memoryNew.projectHelp')}</p></div>
  <button class="btn-secondary btn-sm btn-touch" type="button" data-memory-add onclick={onAdd} {disabled}><Plus size={16} strokeWidth={1.8} aria-hidden="true"/>{$t('memoryNew.add')}</button>
 </header>
 <form class="search memory-list-search" onsubmit={event=>{event.preventDefault();onSearch();}} role="search"><Search size={17} strokeWidth={1.8} aria-hidden="true"/><input class="input--bare" type="search" data-memory-search aria-label={$t('memoryNew.search')} placeholder={$t('memoryNew.search')} bind:value={query} oninput={onSearch}/></form>
 {#if loading && !page}<p class="memory-status" role="status">{$t('memoryNew.loading')}</p>
 {:else if page?.rows.length}
  <div class="section-head"><span class="section-title">{$t('memoryNew.remembered')}</span><span class="section-count">{formatCountBadge(page.total)}</span></div>
  <ul class="list memory-rows" data-kit>{#each page.rows as row (`${row.ref.generation}:${row.ref.rowId}`)}<li class="list-row"><button class="list-main memory-row" type="button" data-memory-row={row.ref.rowId} onclick={event=>onOpen(row,event.currentTarget)}><span class="list-text"><span class="list-title list-title--wrap">{row.text}</span>{#if row.updatedAt}<time class="list-meta" datetime={row.updatedAt}>{date(row.updatedAt)}</time>{/if}</span><ChevronRight size={16} strokeWidth={1.8} class="memory-row-chevron icon--muted" aria-hidden="true"/></button></li>{/each}</ul>
  {#if page.nextCursor}<div class="list-more"><button type="button" class="btn-ghost btn-sm" onclick={onMore} disabled={loading}>{$t('memoryNew.more')}</button></div>{/if}
 {:else if page}<div class="empty empty--compact" data-kit><p class="empty-title">{$t(query?'memoryNew.noResults':'memoryNew.empty')}</p>{#if !query}<p class="empty-text">{$t('memoryNew.emptyHelp')}</p>{/if}{#if query}<div class="empty-actions"><button type="button" class="btn-secondary btn-sm" onclick={()=>{query='';onSearch();}}>{$t('memoryNew.clearSearch')}</button></div>{/if}</div>{/if}
</section>
