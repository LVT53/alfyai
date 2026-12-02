<script lang="ts">
import SectionIndex from "$lib/components/ui/SectionIndex.svelte";
import { t } from "$lib/i18n";
import { PRIVACY_POLICY_SECTIONS } from "$lib/i18n/legal";

let { scrollRoot }: { scrollRoot?: HTMLElement } = $props();

type PolicyBlock = { paragraph: string } | { bullets: string[] };

function policyBlocks(body: string): PolicyBlock[] {
	const blocks: PolicyBlock[] = [];
	for (const line of body.split("\n")) {
		if (!line) continue;
		if (line.startsWith("• ")) {
			const previous = blocks.at(-1);
			if (previous && "bullets" in previous)
				previous.bullets.push(line.slice(2));
			else blocks.push({ bullets: [line.slice(2)] });
		} else {
			blocks.push({ paragraph: line });
		}
	}
	return blocks;
}

const sections = $derived(
	PRIVACY_POLICY_SECTIONS.map((id) => ({
		id,
		label: $t(`legal.privacy.section.${id}.title`),
		blocks: policyBlocks($t(`legal.privacy.section.${id}.body`)),
	})),
);
</script>

<div class="public-head public-head--start">
	<h1 class="public-title">{$t("legal.privacy.title")}</h1>
	<p class="public-line">{$t("legal.privacy.lastUpdatedLabel")}: {$t("legal.privacy.lastUpdatedDate")}</p>
</div>
<p class="policy-intro">{$t("legal.privacy.intro")}</p>

<div class="section-layout policy-layout">
	<SectionIndex mode="scroll" items={sections} ariaLabel={$t("legal.privacy.indexLabel")} {scrollRoot} columnEl={scrollRoot} />
	<div class="section-body">
		{#each sections as { id, label, blocks } (id)}
			<section {id} data-section={id}>
				<h2 class="section-heading">{label}</h2>
				<div class="policy-text">
					{#each blocks as block}
						{#if "bullets" in block}
							<ul>
								{#each block.bullets as bullet}
									<li>{bullet}</li>
								{/each}
							</ul>
						{:else}
							<p>{block.paragraph}</p>
						{/if}
					{/each}
				</div>
			</section>
		{/each}
	</div>
</div>

<style>
	.policy-intro,
	.policy-text {
		overflow-wrap: anywhere;
		line-height: 1.7;
	}

	.policy-intro {
		margin: var(--space-md) 0 0;
		max-width: var(--section-body-w);
	}

	.policy-layout {
		margin-top: var(--space-xl);
	}

	.policy-text {
		margin-top: var(--space-sm);
		font-size: 0.9375rem;
	}

	.policy-text p,
	.policy-text ul {
		margin: 0 0 var(--space-sm);
	}

	.policy-text ul {
		padding-inline-start: var(--space-lg);
		list-style: disc;
	}

	.policy-text li + li {
		margin-top: var(--space-sm);
	}

	@media (width < 640px) {
		.policy-layout {
			margin-top: var(--space-lg);
		}

		.policy-text {
			font-size: 1rem;
		}
	}
</style>
