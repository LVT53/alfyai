<script lang="ts">
// Dismissible notice shown above the chat message area / composer when the
// server reports degraded tool backends. Polls /api/system/capabilities on
// mount and every DEGRADED_CAPABILITIES_POLL_MS; dismissal is session-scoped
// and keyed by the set of degraded tools so a new outage re-shows the banner.

import { TriangleAlert } from "@lucide/svelte";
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
} from "$lib/client/degraded-capabilities";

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
	if (pollMs <= 0) return;
	const timer = setInterval(() => {
		void refresh();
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

<style>
	.chat-health {
		container: notices / inline-size;
		width: min(100%, 780px);
		margin: 0 auto var(--space-sm);
	}
</style>
