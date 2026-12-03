<script lang="ts">
import { Coins, ExternalLink, Gauge } from "@lucide/svelte";
import type { ModelProvider } from "$lib/client/api/models";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import InfoTooltip from "$lib/components/ui/InfoTooltip.svelte";
import ModelIcon from "$lib/components/ui/ModelIcon.svelte";
import { t } from "$lib/i18n";
import {
	regionCodeToFlag,
	regionDisplayName,
} from "$lib/services/processing-region";
import { uiLanguage } from "$lib/stores/settings";
import { modelReplyPrice, modelSpeed } from "./model-facts";

let {
	providers = [],
	currentId = null,
	status = "ready",
	onSelect,
	onClose,
	onRetry,
}: {
	providers?: ModelProvider[];
	currentId?: string | null;
	status?: "loading" | "ready" | "failed";
	onSelect: (id: string) => void;
	onClose: () => void;
	onRetry?: () => void;
} = $props();

let groups = $derived(
	providers.filter((provider) => provider.models.length > 0),
);
</script>

<DialogShell
	title={$t("modelSelector.guideTitle")}
	description={$t("modelSelector.guideDescription")}
	maxWidthClass="max-w-[600px]"
	zIndexClass="z-[var(--z-menu)]"
	phonePresentation="sheet"
	scrollPanel
	fixedHeader
	{onClose}
>
	{#if status === "loading"}
		<p class="text-sm text-text-muted" role="status">{$t("modelSelector.loading")}</p>
	{:else if status === "failed"}
		<div class="cant-open cant-open--card">
			<p role="status">{$t("modelSelector.loadFailed")}</p>
			<button class="btn-secondary btn-sm" type="button" onclick={onRetry}>{$t("common.retry")}</button>
		</div>
	{:else if groups.length === 0}
		<div class="empty empty--compact" data-kit><p class="empty-text">{$t("modelSelector.guideEmpty")}</p></div>
	{:else}
		{#each groups as provider (provider.id)}
			{@const region = regionDisplayName(provider.processingRegionCode, $uiLanguage)}
			<section class="model-group" aria-label={provider.displayName}>
				<header class="model-group-head">
					<ModelIcon iconUrl={provider.iconUrl} displayName={provider.displayName} size={22} />
					<div class="model-group-title">
						<h3 title={provider.displayName}>{provider.displayName}</h3>
						{#if region}
							<p class="model-region">
								<span aria-hidden="true">{regionCodeToFlag(provider.processingRegionCode)}</span>
								<span aria-hidden="true">{region}</span>
								<span class="sr-only">{$t("modelSelector.processingRegion", { region })}</span>
							</p>
						{/if}
					</div>
					{#if provider.privacyPolicyUrl}
						<a class="btn-ghost btn-sm" href={provider.privacyPolicyUrl} target="_blank" rel="noopener noreferrer">
							{$t("modelSelector.privacyPolicy")}
							<ExternalLink size={14} strokeWidth={2} aria-hidden="true" />
						</a>
					{/if}
				</header>

				{#each provider.models as model (model.id)}
					{@const allowsPersonalData = model.allowsPersonalData ?? provider.allowsPersonalData}
					{@const note = $uiLanguage === "hu" ? model.guideNoteHu || model.guideNoteEn : model.guideNoteEn || model.guideNoteHu}
					{@const speed = modelSpeed(model.estimatedTokensPerSecond, $uiLanguage)}
					{@const price = modelReplyPrice(model, $uiLanguage)}
					<article class="model-row" aria-label={model.displayName}>
						<ModelIcon iconUrl={model.iconUrl ?? provider.iconUrl} displayName={model.displayName} size={28} />
						<div class="model-name">
							<h4 title={model.displayName}>{model.displayName}</h4>
							{#if allowsPersonalData !== undefined}
								<InfoTooltip
									label={$t("chat.modelGuide.personalLabel", { model: model.displayName })}
									text={$t(allowsPersonalData ? "chat.modelGuide.personalYes" : "chat.modelGuide.personalNo")}
								/>
							{/if}
						</div>
						{#if currentId === model.id}
							<span class="chip chip--status chip--accent">{$t("modelSelector.inUse")}</span>
						{:else}
							<button
								type="button"
								class="btn-secondary btn-sm"
								aria-label={$t("modelSelector.useNamed", { model: model.displayName })}
								onclick={() => onSelect(model.id)}
							>{$t("modelSelector.use")}</button>
						{/if}
						{#if note}<p class="model-note" title={note}>{note}</p>{/if}
						{#if speed || price}
							<p class="model-facts">
								{#if speed}
									<span><Gauge size={14} strokeWidth={2} aria-hidden="true" />{$t(`modelSelector.speed.${speed.speed}`)} · {$t("modelSelector.speedWords", { words: speed.words })}</span>
								{/if}
								{#if price}
									<span><Coins size={14} strokeWidth={2} aria-hidden="true" />{price.kind === "free" ? $t("modelSelector.costNoCost") : $t("modelSelector.replyPrice", { amount: price.amount })}</span>
								{/if}
							</p>
						{/if}
					</article>
				{/each}
			</section>
		{/each}
	{/if}

	{#snippet footer()}
		<button class="btn-secondary btn-sm" type="button" onclick={onClose}>{$t("common.close")}</button>
	{/snippet}
</DialogShell>

<style>
	.model-group + .model-group {
		margin-top: var(--space-lg);
	}

	.model-group-head {
		display: flex;
		align-items: center;
		gap: var(--space-sm);
		min-height: 44px;
	}

	.model-group-title {
		flex: 1;
		min-width: 0;
	}

	/*
	 * One size for each kind of text, all from the app's scale and read from the
	 * guide mockup: the dialog's title is DialogShell's; a provider's name is
	 * --text-sm bold; a model's name is --text-base bold; what a model is good at
	 * is --text-sm; a provider's region and a model's facts are --text-xs muted.
	 * "In use" is the kit's status chip and "Use" its small button, so no
	 * element here is left to inherit the page's 1rem.
	 */
	.model-group h3, .model-row h4 {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		line-height: 1.3;
		color: var(--text-primary);
	}

	.model-group h3 {
		font-size: var(--text-sm);
		font-weight: 700;
	}

	.model-region {
		display: flex;
		align-items: start;
		gap: var(--space-xs);
		overflow-wrap: anywhere;
		font-size: var(--text-xs);
		line-height: 1.3;
		color: var(--text-muted);
	}

	.model-group-head a {
		max-width: 52%;
		white-space: normal;
		hyphens: auto;
	}

	.model-row {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto;
		align-items: center;
		column-gap: var(--space-sm);
		padding-block: var(--space-md);
		border-top: 1px solid var(--border-subtle);
	}

	.model-row:first-of-type {
		padding-top: var(--space-sm);
		border: 0;
	}

	.model-name {
		display: flex;
		align-items: center;
		min-width: 0;
		gap: var(--space-xs);
	}

	.model-name h4 {
		min-width: 0;
	}

	.model-row h4 {
		font-size: var(--text-base);
		font-weight: 700;
	}

	.model-note, .model-facts {
		grid-column: 2 / -1;
		margin-top: var(--space-xs);
	}

	.model-note {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		font-size: var(--text-sm);
		line-height: 1.5;
		color: var(--text-primary);
	}

	.model-facts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-xs) var(--space-md);
		overflow-wrap: anywhere;
		font-size: var(--text-xs);
		line-height: 1.4;
		color: var(--text-muted);
	}

	.model-facts span {
		display: inline-flex;
		align-items: center;
		gap: var(--space-xs);
		min-width: 0;
	}

	.model-facts span :global(svg) {
		flex: none;
	}

	@media (pointer: coarse) {
		.model-group-head a, .model-row button {
			min-height: 44px;
			min-width: 44px;
		}
	}
</style>
