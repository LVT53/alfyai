<script lang="ts">
// The screen's only search, and it covers the whole screen rather than one
// table: every setting, its key, and every provider.
import { Search, X } from "@lucide/svelte";
import { onDestroy } from "svelte";
import { fly } from "svelte/transition";
import { t } from "$lib/i18n";
import { reducedMotionAware } from "$lib/utils/motion";
import { SYSTEM_PAGE_LABEL_KEY, type SystemSearchItem } from "./pages";
import "./system.css";

// The results panel opens and closes on the same helper the rest of the
// screen uses, so it never snaps in or out.
const resultsFly = reducedMotionAware(fly);

let {
	items,
	onselect,
}: {
	items: SystemSearchItem[];
	onselect: (item: SystemSearchItem) => void;
} = $props();

let query = $state("");
let searchInput = $state<HTMLInputElement>();
let clearButton = $state<HTMLButtonElement>();
let closeTimer: ReturnType<typeof setTimeout> | undefined;

onDestroy(() => clearTimeout(closeTimer));
let open = $state(false);
let activeIndex = $state(0);

const results = $derived.by(() => {
	const needle = query.trim().toLowerCase();
	if (needle.length < 2) return [];
	return items
		.filter(
			(item) =>
				item.label.toLowerCase().includes(needle) ||
				(item.sub ?? "").toLowerCase().includes(needle),
		)
		.slice(0, 40);
});

function choose(item: SystemSearchItem) {
	onselect(item);
	open = false;
	query = "";
}

function clearSearch() {
	query = "";
	activeIndex = 0;
	open = false;
	searchInput?.focus();
}

function onkeydown(event: KeyboardEvent) {
	if (event.key === "Escape") {
		open = false;
		return;
	}
	if (results.length === 0) return;
	if (event.key === "ArrowDown") {
		event.preventDefault();
		activeIndex = (activeIndex + 1) % results.length;
	} else if (event.key === "ArrowUp") {
		event.preventDefault();
		activeIndex = (activeIndex - 1 + results.length) % results.length;
	} else if (event.key === "Enter") {
		event.preventDefault();
		const item = results[activeIndex];
		if (item) choose(item);
	}
}
</script>

<div class="sys-search">
	<div class="search">
		<Search size={16} strokeWidth={1.8} aria-hidden="true" />
		<input
			class="input--bare"
			type="search"
			role="combobox"
			aria-expanded={open && query.trim().length >= 2}
			aria-controls="sys-search-results"
			aria-activedescendant={open && results.length ? `sys-search-option-${activeIndex}` : undefined}
			aria-label={$t('admin.system.search.a11y')}
			placeholder={$t('admin.system.search.placeholder')}
			data-testid="system-search"
			bind:this={searchInput}
			bind:value={query}
			oninput={() => {
				open = true;
				activeIndex = 0;
			}}
			onfocus={() => {
				clearTimeout(closeTimer);
				open = true;
			}}
			onblur={(event) => {
				if (event.relatedTarget === clearButton) open = false;
				else closeTimer = setTimeout(() => (open = false), 120);
			}}
			{onkeydown}
		/>
		<button
			type="button"
			bind:this={clearButton}
			class="btn-icon-bare btn-sm search-clear"
			aria-label={$t('searchModal.clear')}
			onclick={clearSearch}
		>
			<X size={14} strokeWidth={2} aria-hidden="true" />
		</button>
	</div>

	{#if open && query.trim().length >= 2}
		<div
			class="list-popover"
			id="sys-search-results"
			role="listbox"
			transition:resultsFly={{ y: -4, duration: 140 }}
		>
			{#if results.length === 0}
				<p class="sys-search-empty">{$t('admin.system.search.empty', { query })}</p>
			{:else}
				{#each results as item, index (item.id)}
					<button
						type="button"
						role="option"
						id={`sys-search-option-${index}`}
						aria-selected={index === activeIndex}
						data-active={index === activeIndex}
						class="list-row list-row--option list-row--active-fill sys-search-result"
						class:is-active={index === activeIndex}
						onmousedown={(event) => {
							event.preventDefault();
							choose(item);
						}}
						onmouseenter={() => (activeIndex = index)}
					>
						<span class="sys-result-label list-title">{item.label}</span>
						{#if item.sub}
							<span class="setting-key">
								{#each item.sub.match(/[^_]+_?|_/g) ?? [] as segment, index}
									{#if index > 0}<wbr />{/if}{segment}
								{/each}
							</span>
						{/if}
						<span class="chip chip--status chip--muted">
							{$t(SYSTEM_PAGE_LABEL_KEY[item.page])}
						</span>
					</button>
				{/each}
			{/if}
		</div>
	{/if}
</div>
