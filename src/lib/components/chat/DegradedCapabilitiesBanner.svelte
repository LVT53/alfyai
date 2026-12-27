<script lang="ts">
// Dismissible notice shown above the chat message area / composer when the
// server reports degraded tool backends. Polls /api/system/capabilities on
// mount and every DEGRADED_CAPABILITIES_POLL_MS; dismissal is session-scoped
// and keyed by the set of degraded tools so a new outage re-shows the banner.
// A second band of the same kind says when somebody's Memory needs attention;
// its number is shared with Administration (stores/memory-attention.ts) and is
// read at most once per poll, not on every mount.

import { Brain, TriangleAlert } from "@lucide/svelte";
import { onMount } from "svelte";
import { t } from "$lib/i18n";
import Notice from "$lib/components/ui/Notice.svelte";
import {
	type DegradedCapability,
	fetchSystemCapabilities,
} from "$lib/client/api/system";
import {
	DEGRADED_CAPABILITIES_POLL_MS,
	degradedSignature,
	degradedToolLabels,
	dismissDegradedBanner,
	dismissMemoryBand,
	isDegradedBannerDismissed,
	memoryBandDismissedFor,
} from "$lib/client/degraded-capabilities";
import {
	checkMemoryAttention,
	memoryAttention,
} from "$lib/stores/memory-attention";

let {
	isAdmin = false,
	pollMs = DEGRADED_CAPABILITIES_POLL_MS,
	variant = "card",
}: {
	isAdmin?: boolean;
	pollMs?: number;
	variant?: "card" | "strip";
} = $props();

let degraded: DegradedCapability[] = $state([]);
let dismissedSignature = $state<string | null>(null);

const signature = $derived(degradedSignature(degraded));
const visible = $derived(
	isAdmin && degraded.length > 0 && dismissedSignature !== signature,
);
const toolLabels = $derived(degradedToolLabels(degraded, (key) => $t(key)));

let memoryDismissedFor = $state(memoryBandDismissedFor());
const memoryCount = $derived($memoryAttention ?? 0);
const memoryVisible = $derived(isAdmin && memoryCount > memoryDismissedFor);

function dismissMemory(count: number) {
	dismissMemoryBand(count);
	memoryDismissedFor = count;
}

// What was dismissed falls with the real number, so trouble that is put right
// and comes back shows again.
$effect(() => {
	if ($memoryAttention !== null && $memoryAttention < memoryDismissedFor)
		dismissMemory($memoryAttention);
});

async function refresh() {
	try {
		const response = await fetchSystemCapabilities();
		degraded = response.degraded;
		dismissedSignature = isDegradedBannerDismissed(response.degraded)
			? degradedSignature(response.degraded)
			: null;
	} catch {
		// Capability status is advisory; a failed poll keeps the last state.
	}
}

function dismiss() {
	dismissDegradedBanner(degraded);
	dismissedSignature = signature;
}

// Tool health is operator information: members never see the banner and
// never poll for it. Only admins are told which capabilities are degraded.
onMount(() => {
	if (!isAdmin) return;
	void refresh();
	void checkMemoryAttention();
	if (pollMs <= 0) return;
	const timer = setInterval(() => {
		void refresh();
		void checkMemoryAttention({ force: true });
	}, pollMs);
	return () => clearInterval(timer);
});
</script>

{#if visible}
	<div class:chat-health={variant === 'card'}>
		<Notice
			shape="band"
			hideDescriptionWhenNarrow
			tone="warning"
			role="status"
			title={$t('chat.degradedBanner.title', { tools: toolLabels.join(', ') })}
			text={$t('chat.degradedBanner.description')}
			close={{ label: $t('chat.degradedBanner.dismiss'), onclick: dismiss }}
			testId="degraded-capabilities-banner"
		>
			{#snippet icon()}<TriangleAlert size={18} aria-hidden="true" />{/snippet}
			{#snippet action()}
				<a class="btn-secondary btn-sm" href="/settings?section=tool-health" data-testid="degraded-capabilities-admin-link">
					{$t('chat.degradedBanner.adminLink')}
				</a>
			{/snippet}
		</Notice>
	</div>
{/if}

{#if memoryVisible}
	<div class:chat-health={variant === 'card'}>
		<Notice
			shape="band"
			hideDescriptionWhenNarrow
			tone="warning"
			role="status"
			title={$t('chat.memoryBand.title', { count: memoryCount })}
			text={$t('chat.memoryBand.description')}
			close={{ label: $t('chat.degradedBanner.dismiss'), onclick: () => dismissMemory(memoryCount) }}
			testId="memory-attention-band"
		>
			{#snippet icon()}<Brain size={18} aria-hidden="true" />{/snippet}
			{#snippet action()}
				<a class="btn-secondary btn-sm" href="/admin#memory" data-testid="memory-attention-link">
					{$t('chat.memoryBand.link')}
				</a>
			{/snippet}
		</Notice>
	</div>
{/if}

<style>
	.chat-health {
		container: notices / inline-size;
		width: min(100%, 780px);
		margin: 0 auto var(--space-sm);
	}
</style>
