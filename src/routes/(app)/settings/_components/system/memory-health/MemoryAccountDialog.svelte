<script lang="ts">
// One account's Memory: what is wrong, the problems behind it and what can be
// done. It only draws and asks; the page reads and acts.
import { Check, Info, TriangleAlert } from "@lucide/svelte";
import { onDestroy, tick } from "svelte";
import ConfirmDialog from "$lib/components/ui/ConfirmDialog.svelte";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";
import {
	MEMORY_PROBLEM_GROUPS,
	type MemoryAccountDetail,
	type MemoryAccountHealth,
	type MemoryHealthAction,
} from "$lib/memory-health-types";
import { uiLanguage } from "$lib/stores/settings";
import Disclosure from "../../connections/Disclosure.svelte";
import "../system.css";
import {
	ACTION_WORDS,
	accountName,
	ageText,
	explainAccount,
	groupProblems,
	type HealthHeadline,
	KIND_WORDS,
	offeredActions,
	PROBLEM_STATUS_WORDS,
	STATE_WORDS,
} from "./memory-health-words";
import StatusChip from "./StatusChip.svelte";

let {
	account,
	detail,
	detailFailed = false,
	gone = false,
	now,
	everybody = null,
	acting = null,
	result = null,
	onAction,
	onReload,
	onClose,
	onClosed,
}: {
	account: MemoryAccountHealth;
	/** Null until the problems are read. */
	detail: MemoryAccountDetail | null;
	detailFailed?: boolean;
	/** The account was removed while this was open. */
	gone?: boolean;
	now: number;
	/** What stops learning for everyone, if something does. */
	everybody?: HealthHeadline | null;
	acting?: MemoryHealthAction | null;
	/** What the last action did; a new object each time. */
	result?: { failed: boolean; text: string } | null;
	onAction: (action: MemoryHealthAction) => void;
	onReload: () => void;
	onClose: () => void;
	/** The dialog has left the page and handed focus back. */
	onClosed: () => void;
} = $props();

const IDS_SHOWN = 5;

let confirming = $state<MemoryHealthAction | null>(null);
let body = $state<HTMLDivElement>();
let resultEl = $state<HTMLDivElement>();

const { label, initials } = $derived(accountName(account));
const problems = $derived(groupProblems(detail?.problems ?? []));
const actions = $derived(gone ? [] : offeredActions(account));
const confirmWords = $derived(
	confirming ? ACTION_WORDS[confirming].confirm : undefined,
);
const confirmCount = $derived(
	confirming ? Number(account.actions[confirming]) : 0,
);
const technical = $derived(
	problems.length > 0 || Boolean(account.lane?.workerId),
);

// What happened is shown above the buttons, which a phone may have scrolled
// away. The pressed button may be gone with the problem it solved: the focus
// then goes there too, never back to the top of the page.
$effect(() => {
	if (!result) return;
	void tick().then(() => {
		if (!body?.contains(document.activeElement)) resultEl?.focus();
		resultEl?.scrollIntoView?.({ block: "nearest" });
	});
});

onDestroy(() => void tick().then(onClosed));

function press(action: MemoryHealthAction) {
	if (acting) return;
	if (ACTION_WORDS[action].confirm) confirming = action;
	else onAction(action);
}

function confirm() {
	const action = confirming;
	confirming = null;
	if (action) onAction(action);
}

function moment(iso: string): string {
	return new Intl.DateTimeFormat($uiLanguage, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(new Date(iso));
}
</script>

{#snippet when(labelText: string, iso: string | null | undefined, missing: string)}
	<div class="meta-row">
		<dt>{labelText}</dt>
		<dd>
			{#if iso}
				{moment(iso)} <span class="sys-muted">· {ageText($t, 'ago', iso, now)}</span>
			{:else}
				{missing}
			{/if}
		</dd>
	</div>
{/snippet}

<DialogShell
	title={label}
	{onClose}
	phonePresentation="sheet"
	scrollPanel
	maxWidthClass="max-w-[38rem]"
	titleVisuallyHidden
>
	<div class="account" bind:this={body} data-testid="memory-account-detail">
		<div class="account-head">
			<span class="avatar avatar--lg" data-kit aria-hidden="true">{initials}</span>
			<div class="account-who">
				<h3 class="account-name">{label}</h3>
				{#if label !== account.email}<p class="account-email">{account.email}</p>{/if}
				<StatusChip words={STATE_WORDS[account.state]} testId="memory-account-dialog-state" />
			</div>
		</div>

		<div class="account-result" tabindex="-1" bind:this={resultEl} data-testid="memory-action-result">
			{#key result}
				{#if result}
					<Notice
						shape="inline"
						tone={result.failed ? 'error' : 'success'}
						role={result.failed ? 'alert' : 'status'}
						title=""
						text={result.text}
					>
						{#snippet icon()}
							{#if result?.failed}
								<TriangleAlert size={14} aria-hidden="true" />
							{:else}
								<Check size={14} aria-hidden="true" />
							{/if}
						{/snippet}
					</Notice>
				{/if}
			{/key}
		</div>

		{#if gone}
			<p class="account-explain">{$t('admin.memoryHealth.account.gone')}</p>
		{:else}
			<p class="account-explain" data-testid="memory-account-explain">{$t(explainAccount(account))}</p>
			{#if everybody}
				<Notice shape="inline" tone="warning" role="region" title="" text={$t(everybody.title)}>
					{#snippet icon()}<Info size={14} aria-hidden="true" />{/snippet}
				</Notice>
			{/if}

			<dl class="meta-list">
				{#if account.since && account.state !== 'healthy'}
					{@render when($t('admin.memoryHealth.account.since'), account.since, '')}
				{/if}
				{@render when($t('admin.memoryHealth.account.lastLearned'), account.lastLearnedAt, $t('admin.memoryHealth.accounts.neverLearned'))}
				{#if account.counts.waiting > 0}
					<div class="meta-row">
						<dt>{$t('admin.memoryHealth.stat.waiting')}</dt>
						<dd>{account.counts.waiting}</dd>
					</div>
				{/if}
				{#if account.oldestWaitingAt}
					{@render when($t('admin.memoryHealth.account.oldestWaiting'), account.oldestWaitingAt, '')}
				{/if}
				{#if account.counts.repairing}
					<div class="meta-row">
						<dt>{$t('admin.memoryHealth.account.repairing')}</dt>
						<dd>{account.counts.repairing}</dd>
					</div>
				{/if}
				{#if account.state !== 'not_on_hindsight'}
					{@render when($t('admin.memoryHealth.account.worker'), account.lane?.seenAt, $t('admin.memoryHealth.account.workerNever'))}
				{/if}
				{#if account.lane?.pausedAt}
					{@render when($t('admin.memoryHealth.account.pausedSince'), account.lane.pausedAt, '')}
				{/if}
			</dl>

			{#if detailFailed && !detail}
				<div class="account-section" role="alert">
					<p class="sys-sm">{$t('admin.memoryHealth.problems.loadFailed')}</p>
					<button type="button" class="btn-secondary btn-sm mt-2" onclick={onReload}>{$t('common.tryAgain')}</button>
				</div>
			{:else if !detail}
				<p class="account-section sys-sm sys-muted">{$t('admin.memoryHealth.problems.loading')}</p>
			{:else if problems.length > 0}
				<section class="account-section" data-testid="memory-problems">
					<div class="section-head">
						<h4 class="section-title">{$t('admin.memoryHealth.problems.title')}</h4>
						<span class="section-count">{detail.problemsTotal}</span>
					</div>
					<ul class="problems">
						{#each problems as problem (problem.key)}
							<li class="problem" data-testid="memory-problem">
								<span class="problem-title">{$t(MEMORY_PROBLEM_GROUPS[problem.group].labelKey)}</span>
								<span class="problem-meta">
									{[
										$t(KIND_WORDS[problem.kind], { count: problem.count }),
										$t(PROBLEM_STATUS_WORDS[problem.status]),
										problem.since && ageText($t, 'lasting', problem.since, now),
									]
										.filter(Boolean)
										.join(' · ')}
								</span>
								{#if problem.nextTryAt}
									<span class="problem-meta">{$t('admin.memoryHealth.problems.nextTry', { time: moment(problem.nextTryAt) })}</span>
								{:else if problem.hint}
									<span class="problem-meta">{$t(problem.hint)}</span>
								{/if}
							</li>
						{/each}
					</ul>
					{#if detail.problems.length < detail.problemsTotal}
						<p class="problem-meta">
							{$t('admin.memoryHealth.problems.partial', { shown: detail.problems.length, total: detail.problemsTotal })}
						</p>
					{/if}
				</section>
			{/if}

			{#if actions.length > 0}
				<section class="account-section" data-testid="memory-actions">
					<ul class="actions">
						{#each actions as { action, count } (action)}
							{@const words = ACTION_WORDS[action]}
							<li class="action">
								<span class="action-text" id={`memory-action-${action}`}>{$t(words.text, { count })}</span>
								<button
									type="button"
									class="btn-secondary btn-sm"
									aria-disabled={acting !== null}
									aria-describedby={`memory-action-${action}`}
									data-testid={`memory-action-${action}`}
									onclick={() => press(action)}
								>
									{acting === action ? $t('admin.working') : $t(words.label)}
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
			{#if account.needsAttention && !actions.some(({ action }) => action !== 'pause')}
				<p class="account-section sys-sm sys-muted" data-testid="memory-no-action">{$t(account.counts.waiting || account.counts.repairing ? 'admin.memoryHealth.actions.noneNow' : 'admin.memoryHealth.actions.none')}</p>
			{/if}

			{#if technical}
				<div class="account-section">
					<Disclosure label={$t('admin.memoryHealth.details.title')} testId="memory-technical">
						<div class="technical">
							{#each problems as problem (problem.key)}
								<div>
									<p>{problem.codes.join(', ') || problem.group}</p>
									{#each problem.jobIds.slice(0, IDS_SHOWN) as id (id)}<p class="sys-muted">{id}</p>{/each}
									{#if problem.jobIds.length > IDS_SHOWN}
										<p class="sys-muted">{$t('admin.memoryHealth.details.more', { count: problem.jobIds.length - IDS_SHOWN })}</p>
									{/if}
								</div>
							{/each}
							{#if account.lane?.workerId}
								<div>
									<p>{$t('admin.memoryHealth.details.worker')}: <span class="sys-muted">{account.lane.workerId}</span></p>
									{#if account.lane.release}
										<p>{$t('admin.memoryHealth.details.release')}: <span class="sys-muted">{account.lane.release}</span></p>
									{/if}
								</div>
							{/if}
						</div>
					</Disclosure>
				</div>
			{/if}
		{/if}
	</div>
	{#snippet footer()}
		<button type="button" class="btn-primary" onclick={onClose}>{$t('common.close')}</button>
	{/snippet}
</DialogShell>

{#if confirmWords}
	<ConfirmDialog
		title={$t(confirmWords.title, { name: label })}
		message={$t(confirmWords.change, { count: confirmCount })}
		confirmText={$t(confirmWords.button)}
		confirmVariant={confirmWords.variant}
		initialFocus="cancel"
		onConfirm={confirm}
		onCancel={() => (confirming = null)}
	>
		<p class="dialog-desc">{$t(confirmWords.keep)}</p>
	</ConfirmDialog>
{/if}

<style>
	.account-head {
		display: flex;
		align-items: flex-start;
		gap: 0.7rem;
	}

	.account-who {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-xs);
		min-width: 0;
	}

	.account-name {
		font-size: 1rem;
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	.account-email,
	.technical {
		font-family: var(--font-mono);
		font-size: var(--text-2xs);
		color: var(--text-muted);
		overflow-wrap: anywhere;
	}

	.account-result:not(:empty) {
		margin-top: var(--space-md);
	}

	.account-explain {
		margin-block: var(--space-md);
		font-size: var(--text-md);
		line-height: 1.5;
	}

	.meta-list {
		display: flex;
		flex-direction: column;
		gap: var(--space-sm);
		margin-top: var(--space-md);
		font-size: var(--text-sm);
	}

	.meta-row {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 var(--space-md);
	}

	.meta-row dt {
		color: var(--text-muted);
	}

	.account-section {
		margin-top: var(--space-md);
		padding-top: var(--space-md);
		border-top: 1px solid var(--border-subtle);
	}

	.problems,
	.actions,
	.technical {
		display: flex;
		flex-direction: column;
		gap: 0.875rem;
	}

	.problem {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.problem-title {
		font-size: var(--text-md);
		overflow-wrap: anywhere;
	}

	.problem-meta {
		font-size: var(--text-sm);
		line-height: 1.45;
		color: var(--text-muted);
	}

	.action {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-md);
	}

	.action-text {
		flex: 1 1 0;
		min-width: 0;
		font-size: var(--text-sm);
		line-height: 1.45;
		color: var(--text-secondary);
	}

	.action > button {
		flex: none;
	}
</style>
