<script lang="ts">
// Dismissible notice shown above the chat message area / composer when the
// server reports degraded tool backends. Polls /api/system/capabilities on
// mount and every DEGRADED_CAPABILITIES_POLL_MS; dismissal is session-scoped
// and keyed by the set of degraded tools so a new outage re-shows the banner.
// A second band of the same kind says when nobody's Memory learns or somebody's
// needs attention: one message at a time, shared with Administration's menu
// (stores/memory-attention.ts) and read at most once per poll, not on every mount.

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
	isDegradedBannerDismissed,
	MEMORY_TROUBLE_WORDS,
} from "$lib/client/degraded-capabilities";
import {
	checkMemoryAttention,
	dismissMemoryTrouble,
	memoryBand,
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

<!-- One box for both: the chat page lays its status boxes out side by side on a narrow window. -->
{#if visible || (isAdmin && $memoryBand)}
	<div class:chat-health={variant === 'card'}>
		{#if visible}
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
		{/if}

		{#if isAdmin && $memoryBand}
			{@const trouble = $memoryBand}
			{@const words = MEMORY_TROUBLE_WORDS[trouble.kind]}
			<Notice
				shape="band"
				hideDescriptionWhenNarrow={trouble.kind === 'accounts'}
				tone="warning"
				role="status"
				title={$t(words.title, { count: trouble.count })}
				text={$t(words.text)}
				close={{ label: $t('chat.degradedBanner.dismiss'), onclick: () => dismissMemoryTrouble(trouble) }}
				testId="memory-attention-band"
			>
				{#snippet icon()}<Brain size={18} aria-hidden="true" />{/snippet}
				{#snippet action()}
					<a class="btn-secondary btn-sm" href="/admin#memory" data-testid="memory-attention-link">
						{$t('chat.memoryBand.link')}
					</a>
				{/snippet}
			</Notice>
		{/if}
	</div>
{/if}

<style>
	.chat-health {
		container: notices / inline-size;
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-sm);
		width: min(100%, 780px);
		margin: 0 auto var(--space-sm);
	}
</style>
