<script lang="ts">
// Whether everybody's Memory is all right, and what to press when it is not.
// It reads everything itself, so nothing is asked before somebody opens it, and
// refreshes quietly while it is open: what is on screen stays usable and an
// answer only replaces what changed.
import { RefreshCw, TriangleAlert } from "@lucide/svelte";
import { onMount, tick } from "svelte";
import { goto } from "$app/navigation";
import {
	fetchHindsightStatus,
	fetchMemoryAccountHealth,
	fetchMemoryHealth,
	runMemoryHealthAction,
} from "$lib/client/api/admin-memory-health";
import { ApiError } from "$lib/client/api/http";
import { createRepeatedRead } from "$lib/client/repeated-read";
import Stat from "$lib/components/analytics/Stat.svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";
import type {
	HindsightStatusReport,
	MemoryAccountDetail,
	MemoryAccountHealth,
	MemoryHealthAction,
	MemoryHealthReport,
} from "$lib/memory-health-types";
import { noteMemoryHealth } from "$lib/stores/memory-attention";
import { uiLanguage } from "$lib/stores/settings";
import { showToast } from "$lib/stores/toast";
import "../system.css";
import MemoryAccountDialog from "./MemoryAccountDialog.svelte";
import MemoryAccountList from "./MemoryAccountList.svelte";
import {
	actionResult,
	ageText,
	HINDSIGHT_WORDS,
	healthHeadline,
	overdueDeletions,
} from "./memory-health-words";
import StatusChip from "./StatusChip.svelte";

let { onOpenSetting }: { onOpenSetting: (key: string) => void } = $props();

let root = $state<HTMLDivElement>();
let report = $state.raw<MemoryHealthReport | null>(null);
let failed = $state(false);

let hindsight = $state.raw<HindsightStatusReport | null>(null);
let hindsightFailed = $state(false);
let rechecking = $state(false);

/** Kept while the dialog closes, and when the account is removed under it. */
let selected = $state.raw<MemoryAccountHealth | null>(null);
let opened = $state(false);
let detail = $state.raw<MemoryAccountDetail | null>(null);
let detailFailed = $state(false);
let gone = $state(false);
let acting = $state<MemoryHealthAction | null>(null);
let result = $state.raw<{ failed: boolean; text: string } | null>(null);

// Ages count from the server's own clock.
const now = $derived(Date.parse(report?.generatedAt ?? ""));
const headline = $derived(
	report ? healthHeadline(report, hindsight?.status ?? null) : null,
);
const deleted = $derived(report?.overall.deletedAccounts);
const overdue = $derived(report ? overdueDeletions(report.overall) : 0);
/** What is neither learned nor counted as failed. */
const notFailed = $derived.by(() => {
	const { setAside = 0, repairing = 0 } = report?.overall ?? {};
	return [
		setAside && $t("admin.memoryHealth.stat.setAside", { count: setAside }),
		repairing && $t("admin.memoryHealth.stat.repairing", { count: repairing }),
	]
		.filter(Boolean)
		.join(", ");
});

let mounted = false;
let reading = false;
let owed = false;
/** Rises when an action starts and ends: what was read before then is out of date. */
let epoch = 0;
const polling = createRepeatedRead(() => void read(), {
	fastest: 5000,
	slowest: 60_000,
});

/** What an administrator would see change; the server's clock and a lane's last sighting move on every read. */
const seen = (value: unknown) =>
	JSON.stringify(value, (key, inner) =>
		key === "generatedAt" || key === "seenAt" ? undefined : inner,
	);

function accessLost(error: unknown): boolean {
	if (!(error instanceof ApiError) || error.status !== 403) return false;
	mounted = false;
	showToast({ type: "error", message: $t("admin.users.accessLost") });
	void goto("/settings", { replaceState: true, invalidateAll: true });
	return true;
}

/** Runs `change`; a focused row that moved to the other group keeps the focus. */
async function keepingFocus(change: () => void) {
	const userId = document.activeElement?.closest<HTMLElement>(
		"[data-testid='memory-account-row']",
	)?.dataset.userId;
	change();
	if (!userId) return;
	await tick();
	focusRow(userId);
}

function focusRow(userId: string) {
	if (document.activeElement && document.activeElement !== document.body)
		return;
	root
		?.querySelector<HTMLElement>(
			`[data-user-id="${CSS.escape(userId)}"] button`,
		)
		?.focus();
}

async function read() {
	if (reading || acting) {
		owed = true;
		return;
	}
	reading = true;
	owed = false;
	polling.stop();
	const began = epoch;
	const userId = opened && !gone ? selected?.userId : undefined;
	const [all, one] = await Promise.allSettled([
		fetchMemoryHealth(),
		userId ? fetchMemoryAccountHealth(userId) : null,
	]);
	reading = false;
	if (!mounted) return;
	let changed = false;
	if (began === epoch) {
		if (all.status === "fulfilled") {
			changed = seen(all.value) !== seen(report);
			void keepingFocus(() => (report = all.value));
			noteMemoryHealth(all.value.overall);
		} else if (accessLost(all.reason)) return;
		failed = all.status === "rejected";
		if (userId && userId === selected?.userId) {
			if (one.status === "rejected") {
				gone = one.reason instanceof ApiError && one.reason.status === 404;
				detailFailed = !gone;
				selected = accountOf(userId) ?? selected;
			} else if (one.value) {
				changed ||= seen(one.value) !== seen(detail);
				showDetail(one.value);
			}
		}
	}
	if (owed) void read();
	else polling.plan(changed);
}

const accountOf = (userId: string) =>
	report?.accounts.find((account) => account.userId === userId);

function showDetail(value: MemoryAccountDetail) {
	detail = value;
	selected = value.account;
	detailFailed = false;
}

/** On its own: Hindsight can take seconds to answer, or never do. */
let checkingHindsight = false;
async function checkHindsight(refresh = false) {
	if (checkingHindsight) return;
	checkingHindsight = true;
	rechecking = refresh;
	try {
		hindsight = await fetchHindsightStatus({ refresh });
		hindsightFailed = false;
	} catch {
		hindsight = null;
		hindsightFailed = true;
	} finally {
		checkingHindsight = false;
		rechecking = false;
	}
}

function open(userId: string) {
	selected = accountOf(userId) ?? null;
	opened = true;
	detail = null;
	detailFailed = false;
	gone = false;
	result = null;
	void read();
}

async function act(action: MemoryHealthAction) {
	const userId = selected?.userId;
	if (!userId || acting) return;
	acting = action;
	result = null;
	epoch++;
	let outcome: { failed: boolean; text: string };
	try {
		const response = await runMemoryHealthAction(userId, action);
		outcome = { failed: false, text: actionResult($t, response) };
		if (userId === selected?.userId) showDetail(response.detail);
	} catch (error) {
		if (accessLost(error)) return;
		outcome = {
			failed: true,
			text: $t("admin.memoryHealth.action.failed"),
		};
	} finally {
		acting = null;
		epoch++;
	}
	if (!mounted) return;
	if (opened && userId === selected?.userId) result = outcome;
	// The dialog was closed meanwhile.
	else
		showToast({
			type: outcome.failed ? "error" : "success",
			message: outcome.text,
		});
	polling.quicken();
	void read();
}

function clock(iso: string): string {
	return new Intl.DateTimeFormat($uiLanguage, { timeStyle: "short" }).format(
		new Date(iso),
	);
}

function visibilityChanged() {
	if (document.hidden) polling.stop();
	else {
		polling.quicken();
		void read();
		void checkHindsight();
	}
}

onMount(() => {
	mounted = true;
	void read();
	void checkHindsight();
	// The server keeps its own answer for half a minute.
	const timer = setInterval(() => {
		if (!document.hidden) void checkHindsight();
	}, 60_000);
	return () => {
		mounted = false;
		polling.stop();
		clearInterval(timer);
	};
});
</script>

<svelte:document onvisibilitychange={visibilityChanged} />

<div class="sys-stack" bind:this={root} data-testid="system-page-memory">
	{#if report && headline}
		{@const Icon = headline.icon}
		{@const setting = headline.setting}
		<div class="health">
			<Notice
				shape="band"
				tone={headline.tone}
				role="status"
				title={$t(headline.title, { count: headline.count ?? 0 })}
				text={$t(headline.text, {
					count: headline.count ?? 0,
					setting: setting ? $t(setting.label) : '',
				})}
				testId="memory-headline"
			>
				{#snippet icon()}<Icon size={18} aria-hidden="true" />{/snippet}
				{#snippet action()}
					{#if setting}
						<button type="button" class="btn-secondary btn-sm" onclick={() => onOpenSetting(setting.key)}>
							{$t('admin.memoryHealth.headline.workerOffAction')}
						</button>
					{/if}
				{/snippet}
			</Notice>
			{#if failed}
				<Notice
					shape="band"
					tone="warning"
					role="status"
					title={$t('admin.memoryHealth.stale')}
					text={$t('admin.memoryHealth.staleText', { time: clock(report.generatedAt) })}
					testId="memory-stale"
				>
					{#snippet icon()}<TriangleAlert size={18} aria-hidden="true" />{/snippet}
					{#snippet action()}
						<button type="button" class="btn-secondary btn-sm" onclick={() => void read()}>{$t('common.tryAgain')}</button>
					{/snippet}
				</Notice>
			{/if}
		</div>

		<div class="stats">
			<Stat variant="tile" value={String(report.overall.needsAttention)} label={$t('admin.memoryHealth.stat.attention')} />
			<Stat variant="tile" value={String(report.overall.waiting)} label={$t('admin.memoryHealth.stat.waiting')} />
			<Stat
				variant="tile"
				value={String(report.overall.failed)}
				label={$t('admin.memoryHealth.stat.failed')}
				note={notFailed || undefined}
			/>
			<Stat
				variant="tile"
				value={report.overall.oldestWaitingAt
					? ageText($t, 'age', report.overall.oldestWaitingAt, now)
					: $t('admin.memoryHealth.stat.none')}
				label={$t('admin.memoryHealth.stat.oldestWaiting')}
			/>
		</div>
	{/if}

	<section class="card" data-kit data-testid="memory-hindsight">
		<div class="hindsight">
			<div class="hindsight-about">
				<h3 class="card-title">{$t('admin.memoryHealth.hindsight.title')}</h3>
				<p class="card-desc">
					{$t('admin.memoryHealth.hindsight.description')}
					{#if hindsight}{$t('admin.mineruStatus.checked', { time: clock(hindsight.checkedAt) })}{/if}
				</p>
			</div>
			<span class="sys-card-actions">
				{#if hindsight}
					<StatusChip words={HINDSIGHT_WORDS[hindsight.status]} testId="memory-hindsight-status" />
				{:else}
					<span class="chip chip--status chip--muted" data-testid="memory-hindsight-status">
						{hindsightFailed
							? $t('admin.memoryHealth.hindsight.checkFailed')
							: $t('admin.mineruStatus.checking')}
					</span>
				{/if}
				<button
					type="button"
					class="btn-secondary btn-sm"
					aria-disabled={rechecking}
					onclick={() => void checkHindsight(true)}
				>
					<RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
					{rechecking ? $t('admin.mineruStatus.checking') : $t('admin.mineruStatus.recheck')}
				</button>
			</span>
		</div>
	</section>

	{#if report}
		{#if overdue}
			{#if headline?.title !== 'admin.memoryHealth.headline.deletedAccounts'}
				<p class="sys-sm" data-testid="memory-deleted-accounts">
					{$t('admin.memoryHealth.deletedAccounts.failed', { count: overdue })}
				</p>
			{/if}
		{:else if deleted?.waiting}
			<p class="sys-sm sys-muted" data-testid="memory-deleted-accounts">
				{$t('admin.memoryHealth.deletedAccounts.waiting', { count: deleted.waiting })}
			</p>
		{/if}
		<MemoryAccountList accounts={report.accounts} {now} onSelect={open} />
	{:else if failed}
		<div class="empty" data-kit role="alert" data-testid="memory-load-failed">
			<span class="empty-icon"><TriangleAlert size={18} aria-hidden="true" /></span>
			<p class="empty-title">{$t('admin.memoryHealth.loadFailed')}</p>
			<div class="empty-actions">
				<button type="button" class="btn-secondary" onclick={() => void read()}>{$t('common.tryAgain')}</button>
			</div>
		</div>
	{:else}
		<div class="card" data-kit data-testid="memory-loading">
			<p class="sr-only" role="status">{$t('admin.memoryHealth.loading')}</p>
			{#each [1, 2, 3] as n (n)}
				<div class="skeleton-row" aria-hidden="true">
					<span class="skeleton skeleton-circle"></span>
					<div>
						<div class="skeleton skeleton-line"></div>
						<div class="skeleton skeleton-line"></div>
					</div>
				</div>
			{/each}
		</div>
	{/if}
</div>

{#if opened && selected}
	<MemoryAccountDialog
		account={selected}
		{detail}
		{detailFailed}
		{gone}
		{now}
		everybody={headline?.everybody ? headline : null}
		{acting}
		{result}
		onAction={(action) => void act(action)}
		onReload={() => void read()}
		onClose={() => (opened = false)}
		onClosed={() => selected && focusRow(selected.userId)}
	/>
{/if}

<style>
	.health {
		display: flex;
		flex-direction: column;
		gap: var(--space-sm);
		container: notices / inline-size;
	}

	.hindsight {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px;
	}

	.hindsight-about {
		flex: 1 1 16rem;
		min-width: 0;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 12px;
	}

	@container admin-system (max-width: 45rem) {
		.stats {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}
</style>
