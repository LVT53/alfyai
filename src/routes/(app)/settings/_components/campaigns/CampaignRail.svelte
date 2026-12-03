<script lang="ts">
import { Plus } from "@lucide/svelte";
import { t } from "$lib/i18n";
import type { Campaign, CampaignStatus } from "$lib/client/api/campaigns";
import {
	featureNoteLead,
	noteCountLabel,
	tourCountLabel,
	tourLead,
} from "./campaign-labels";

let {
	campaigns,
	selectedCampaignId = null,
	loading = false,
	busy = false,
	onSelect,
	onCreate,
}: {
	campaigns: Campaign[];
	selectedCampaignId?: string | null;
	loading?: boolean;
	busy?: boolean;
	onSelect: (campaignId: string) => void;
	onCreate: () => void;
} = $props();

function campaignName(campaign: Campaign): string {
	return (
		campaign.name?.trim() ||
		$t("admin.campaigns.untitledCampaign", {
			version: String(campaign.version ?? 1),
		})
	);
}

function statusLabel(status: CampaignStatus): string {
	if (status === "draft") return $t("admin.campaigns.status.draft");
	if (status === "published") return $t("admin.campaigns.status.published");
	if (status === "archived") return $t("admin.campaigns.status.archived");
	return String(status);
}

function metaLine(campaign: Campaign): string {
	const slideCount = campaign.slideCount ?? campaign.slides?.length ?? 0;
	const lead =
		campaign.type === "first_run_onboarding"
			? $t("admin.campaigns.type.firstRun")
			: campaign.type === "artifact_tour"
				? tourLead(campaign.releaseVersion, $t).join(" · ")
				: campaign.type === "feature_note"
					? featureNoteLead($t).join(" · ")
					: // `||`, not `??`: a release draft with no version yet carries "",
						// which is not nullish, so `??` left the row reading " · 3 slides".
						campaign.releaseVersion?.trim() ||
						$t("admin.campaigns.versionShort", {
							version: campaign.version ?? 1,
						});
	// A tour is counted by what a reader meets (its steps and the empty-state
	// line) and a feature note in notes; neither reads as "4 slides".
	const count =
		campaign.type === "artifact_tour"
			? tourCountLabel(slideCount, $t)
			: campaign.type === "feature_note"
				? noteCountLabel(slideCount, $t)
				: $t("admin.campaigns.slideCount", { count: slideCount });
	return `${lead} · ${count}`;
}
</script>

<div class="campaign-rail">
	<p class="eyebrow">{$t('admin.campaigns.title')}</p>
	<button type="button" class="btn-primary w-full justify-center gap-1.5" disabled={busy} onclick={onCreate}>
		<Plus size={14} strokeWidth={2} aria-hidden="true" />
		{$t('admin.campaigns.newCampaign')}
	</button>

	<div class="rail-list">
		{#if loading && campaigns.length === 0}
			<p class="rail-note">{$t('admin.campaigns.loading')}</p>
		{:else if campaigns.length === 0}
			<p class="rail-note">{$t('admin.campaigns.empty')}</p>
		{:else}
			{#each campaigns as campaign (campaign.id)}
				<button
					type="button"
					class="list-row list-row--option list-row--active-fill list-row--wrap"
					class:is-active={selectedCampaignId === campaign.id}
					aria-pressed={selectedCampaignId === campaign.id}
					data-testid="admin-campaign-row"
					onclick={() => onSelect(campaign.id)}
				>
					<span class="list-text">
						<span class="list-title">{campaignName(campaign)}</span>
						<span class="list-meta">{metaLine(campaign)}</span>
					</span>
					<span
						class="chip chip--status"
						class:chip--accent={campaign.status === 'draft'}
						class:chip--success={campaign.status === 'published'}
						class:chip--muted={campaign.status === 'archived'}
					>{statusLabel(campaign.status)}</span>
				</button>
			{/each}
		{/if}
	</div>
</div>

<style>
	.campaign-rail {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-width: 0;
	}

	.eyebrow {
		font-size: 0.625rem;
		font-weight: 600;

		letter-spacing: 0.08em;
		color: var(--text-muted);
	}

	.rail-list {
		display: flex;
		flex-direction: column;
		gap: 3px;
		max-height: min(60vh, 34rem);
		overflow-y: auto;
	}

	.rail-note {
		padding: 0.5rem 0.25rem;
		font-size: var(--text-2xs);
		color: var(--text-muted);
	}

</style>
