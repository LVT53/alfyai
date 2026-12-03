<script lang="ts">
import { Search, X } from "@lucide/svelte";
import { makeGrammarFormatters } from "$lib/client/connections/status-grammar";
import type { HomeRecentConversation } from "$lib/client/api/home";
import { t } from "$lib/i18n";
import { conversationDisplayTitle } from "$lib/shared/conversation-title";
import { uiLanguage } from "$lib/stores/settings";

let {
	recent = [],
	nowSeconds = Math.floor(Date.now() / 1000),
}: {
	recent?: HomeRecentConversation[];
	nowSeconds?: number;
} = $props();

const formatters = $derived(
	makeGrammarFormatters($uiLanguage, () => nowSeconds * 1000),
);

function when(updatedAt: number): string {
	return formatters.relative(updatedAt);
}

const PROJECT_CHATS_FIRST = 20;
let query = $state("");
let showAll = $state(false);
let searchInput = $state<HTMLInputElement>();
const search = $derived(query.trim().toLocaleLowerCase($uiLanguage));
const projectRows = $derived(
	search && recent.length > 10
		? recent.filter((chat) =>
				conversationDisplayTitle(chat.title, $t("chat.untitledConversation"))
					.toLocaleLowerCase($uiLanguage)
					.includes(search),
			)
		: showAll
			? recent
			: recent.slice(0, PROJECT_CHATS_FIRST),
);

function clearSearch() {
	query = "";
	searchInput?.focus();
}
</script>

	<section class="project-chats" aria-label={$t('projects.chatsLabel')} data-testid="home-recent">
		<h2 data-testid="home-list-heading">{$t('projects.chats')}</h2>
		{#if recent.length > 10}
			<div class="search project-search">
				<Search size={16} strokeWidth={1.8} aria-hidden="true" />
				<input type="search" class="input--bare" bind:this={searchInput} bind:value={query} placeholder={$t('projects.searchChats')} aria-label={$t('projects.searchChats')} />
				<button type="button" class="btn-icon-bare btn-sm search-clear" aria-label={$t('projects.clearSearch')} onclick={clearSearch}>
					<X size={14} strokeWidth={2} aria-hidden="true" />
				</button>
			</div>
		{/if}
		{#if search && recent.length > 10}
			<p class="project-result" role="status">{$t('projects.searchResults', { count: projectRows.length, total: recent.length })}</p>
		{/if}
		{#if projectRows.length}
			<ul class="list project-chat-list" data-kit>
				{#each projectRows as chat (chat.id)}
					<li class="list-row">
						<a class="list-main" href={`/chat/${chat.id}`} data-testid="home-recent-line">
							<span class="list-text">
								<span class="list-title">{conversationDisplayTitle(chat.title, $t('chat.untitledConversation'))}</span>
							</span>
							<time class="list-time" datetime={new Date(chat.updatedAt * 1000).toISOString()}>{when(chat.updatedAt)}</time>
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="project-result">{$t(search ? 'projects.noMatches' : 'projects.noChats')}</p>
		{/if}
		{#if !search && recent.length > PROJECT_CHATS_FIRST}
			<button class="btn-ghost btn-sm project-more" type="button" aria-expanded={showAll} onclick={() => (showAll = !showAll)}>
				{$t(showAll ? 'projects.showFewer' : 'projects.showAll', { count: recent.length })}
			</button>
		{/if}
	</section>

<style>
	.project-chats { display: flex; flex-direction: column; min-height: 0; margin-top: 32px; }
	.project-chats > :not(.project-chat-list) { flex-shrink: 0; }
	.project-chats h2 { margin: 0 0 8px; font-size: 0.9375rem; font-weight: 700; }
	.project-search { margin-bottom: var(--space-sm); }
	.project-chat-list { min-height: 0; overflow-y: auto; overscroll-behavior: contain; margin: 0; padding: 0; list-style: none; }
	.project-result { margin: 0 0 8px; color: var(--text-muted); font-size: 0.875rem; }
	.project-more { display: block; min-height: 44px; margin: 8px auto 0; }

	@media (max-width: 767px) {
		.project-chats { margin-top: 24px; }
	}

</style>
