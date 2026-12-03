<script lang="ts">
// Connections redesign — the private-processing control, moved from the
// bottom of the page to the top.
//
// It is the main privacy decision on this screen, and it was the last card
// below the connect list and the add grid. It now reads as one sentence with
// the fuller explanation in the tooltip, and carries a state badge so its
// answer is legible without parsing the switch.
import { RefreshCw, Shield } from "@lucide/svelte";
import InfoTooltip from "$lib/components/ui/InfoTooltip.svelte";
import Toggle from "$lib/components/ui/Toggle.svelte";
import { t } from "$lib/i18n";

let {
	localDistill,
	loading = false,
	// Connections redesign — the read failed, so we do NOT know where this
	// user's connected data goes. The switch used to fall back to showing
	// "off", which is a definite answer we did not have; the card now says so
	// and offers the one action that fixes it. Reading it wrong here is a
	// privacy answer read wrong, so it gets its own state rather than a
	// default.
	loadFailed = false,
	onRetry,
	onToggle,
}: {
	localDistill: boolean;
	loading?: boolean;
	loadFailed?: boolean;
	onRetry?: () => void | Promise<void>;
	onToggle: (next: boolean) => void | Promise<void>;
} = $props();
</script>

<section data-kit class="card privacy-card" data-testid="connections-locality">
	<Toggle
		checked={localDistill}
		disabled={loading || loadFailed}
		ariaLabel={$t('connections.locality.headline')}
		onChange={(next) => onToggle(next)}
	/>
	<div class="privacy-text">
		<p class="privacy-headline">{$t('connections.locality.headline')}</p>
		<p class="privacy-summary">
			{$t('connections.locality.summary')}
			<InfoTooltip text={$t('connections.locality.tooltip')} />
		</p>
		{#if loadFailed}
			<p class="privacy-unknown" data-testid="connections-locality-failed">
				{$t('connections.locality.unknown')}
				<button type="button" class="btn-secondary btn-sm btn-touch" onclick={() => onRetry?.()}>
					<RefreshCw size={12} strokeWidth={2.2} aria-hidden="true" />
					{$t('connections.actions.tryAgain')}
				</button>
			</p>
		{/if}
	</div>
	<span
		class="chip chip--status max-[34rem]:hidden"
		class:chip--success={localDistill && !loadFailed}
		class:chip--danger={loadFailed}
		data-testid="connections-locality-state"
	>
		<Shield size={11} strokeWidth={2.2} aria-hidden="true" />
		{#if loadFailed}
			{$t('connections.locality.badgeUnknown')}
		{:else if localDistill}
			{$t('connections.locality.badgeOn')}
		{:else}
			{$t('connections.locality.badgeOff')}
		{/if}
	</span>
</section>

<style>
	.privacy-card {
		display: flex;
		align-items: flex-start;
		gap: 0.875rem;
		padding: 1rem 1.125rem;
	}

	.privacy-text {
		flex: 1 1 auto;
		min-width: 0;
	}

	.privacy-headline {
		margin: 0;
		font-size: 0.9375rem;
		font-weight: 600;
		color: var(--text-primary);
		line-height: 1.3;
	}

	.privacy-summary {
		margin: 0.3125rem 0 0 0;
		font-size: 0.8125rem;
		line-height: 1.55;
		color: var(--text-secondary);
	}

	/* Keeps the tooltip trigger on the sentence's last line instead of
	   dropping to a line of its own. */
	.privacy-summary :global(.info-tooltip) {
		vertical-align: middle;
	}

	.privacy-unknown {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0.5rem 0 0 0;
		font-size: 0.8125rem;
		line-height: 1.5;
		color: var(--danger);
	}

</style>
