<script lang="ts">
import { ChevronRight, Users } from "@lucide/svelte";
import { t } from "$lib/i18n";
import type { MemoryAccountHealth } from "$lib/memory-health-types";
import SystemCard from "../SystemCard.svelte";
import { accountName, ageText, STATE_WORDS } from "./memory-health-words";
import StatusChip from "./StatusChip.svelte";

let {
	accounts,
	now,
	onSelect,
}: {
	/** Worst first, as the server sorts them. */
	accounts: MemoryAccountHealth[];
	now: number;
	onSelect: (userId: string) => void;
} = $props();

const FIRST_SHOWN = 25;
let showAll = $state(false);

const attention = $derived(accounts.filter((a) => a.needsAttention));
const others = $derived(accounts.filter((a) => !a.needsAttention));
const shownOthers = $derived(showAll ? others : others.slice(0, FIRST_SHOWN));
</script>

{#snippet row(account: MemoryAccountHealth)}
	{@const { label, initials } = accountName(account)}
	<li class="list-row list-row--compact" data-testid="memory-account-row" data-user-id={account.userId}>
		<button type="button" class="list-main" aria-haspopup="dialog" onclick={() => onSelect(account.userId)}>
			<span class="avatar avatar--md" data-kit aria-hidden="true">{initials}</span>
			<span class="list-text">
				<span class="list-title">{label}</span>
				<span class="list-meta list-meta--wrap">
					<StatusChip words={STATE_WORDS[account.state]} testId="memory-account-state" />
					{#if account.since && account.state !== 'healthy'}
						<span>{ageText($t, 'lasting', account.since, now)}</span>
					{/if}
					<span>
						{account.lastLearnedAt
							? $t('admin.memoryHealth.accounts.lastLearned', { when: ageText($t, 'ago', account.lastLearnedAt, now) })
							: $t('admin.memoryHealth.accounts.neverLearned')}
					</span>
				</span>
			</span>
			<ChevronRight size={16} class="shrink-0 text-text-muted" aria-hidden="true" />
		</button>
	</li>
{/snippet}

{#snippet group(title: string | null, count: number, rows: MemoryAccountHealth[], testId: string)}
	<section class="account-group" data-testid={testId}>
		{#if title}
			<div class="section-head">
				<h4 class="section-title">{title}</h4>
				<span class="section-count">{count}</span>
			</div>
		{/if}
		<ul class="list" data-kit>
			{#each rows as account (account.userId)}
				{@render row(account)}
			{/each}
		</ul>
	</section>
{/snippet}

<SystemCard title={$t('admin.memoryHealth.accounts.title')} testId="memory-accounts">
	{#if accounts.length === 0}
		<div class="empty empty--compact" data-kit>
			<span class="empty-icon"><Users size={18} aria-hidden="true" /></span>
			<p class="empty-title">{$t('admin.memoryHealth.accounts.empty')}</p>
		</div>
	{/if}
	{#if attention.length > 0}
		{@render group($t('admin.memoryHealth.accounts.attention'), attention.length, attention, 'memory-accounts-attention')}
	{/if}
	{#if others.length > 0}
		{@render group(attention.length > 0 ? $t('admin.memoryHealth.accounts.others') : null, others.length, shownOthers, 'memory-accounts-others')}
		{#if shownOthers.length < others.length}
			<button type="button" class="btn-ghost btn-sm mt-2" onclick={() => (showAll = true)}>
				{$t('admin.memoryHealth.accounts.showAll', { count: others.length })}
			</button>
		{/if}
	{/if}
</SystemCard>

<style>
	.account-group + .account-group {
		margin-top: var(--space-lg);
	}
</style>
