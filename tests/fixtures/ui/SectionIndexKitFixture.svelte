<script lang="ts">
import { FileText, Settings } from "@lucide/svelte";
import SectionIndex from "$lib/components/ui/SectionIndex.svelte";
import SectionLayout from "$lib/components/ui/SectionLayout.svelte";
import type { SectionIndexItem } from "$lib/components/ui/section-index";

const hu = document.documentElement.lang === "hu";
const items: SectionIndexItem[] = Array.from({ length: 22 }, (_, index) => {
	const number = index + 1;
	return {
		id: `section-${number}`,
		label: hu
			? `${number}. Adatkezelési és szolgáltatási beállítások`
			: `Section ${number}`,
		group:
			number >= 2 && number < 22
				? hu
					? "Beállítások"
					: "Preferences"
				: undefined,
		count: number === 1 ? 0 : number === 22 ? 1200 : number,
		icon: number === 1 ? Settings : number === 22 ? FileText : undefined,
	};
});
items.push({
	id: "administration",
	label: hu ? "Adminisztráció" : "Administration",
	href: "/knowledge",
});
let current = $state("section-1");
let column = $state<HTMLElement>();
let dock = $state(new URL(location.href).searchParams.get("dock") === "1");
</script>

<button type="button" class="fixture-dock" onclick={() => (dock = !dock)}>
	{hu ? "Oldalsáv megnyitása" : "Toggle side panel"}
</button>
<div class="fixture-stage">
	<div class="fixture-column" data-page-column bind:this={column}>
		<SectionLayout>
			{#snippet index()}
				<SectionIndex {items} mode="scroll" bind:current scrollRoot={column} ariaLabel={hu ? "Beállítások szakaszai" : "Settings sections"} />
			{/snippet}
			{#each items.filter((item) => !item.href) as item (item.id)}
				<section id={item.id} data-section={item.id}>
					<h2>{item.label}</h2>
				</section>
			{/each}
		</SectionLayout>
	</div>
	{#if dock}
		<aside class="fixture-panel">{hu ? "Oldalsáv" : "Side panel"}</aside>
	{/if}
</div>

<style>
	.fixture-dock {
		min-height: 44px;
	}

	.fixture-stage {
		display: flex;
		height: calc(100dvh - 44px);
		background: var(--surface-page);
		color: var(--text-primary);
	}

	.fixture-column {
		--section-index-maxh: calc(100dvh - 92px);
		flex: 1;
		min-width: 0;
		overflow-y: auto;
		padding: 24px 16px;
	}

	.fixture-panel {
		width: max(0px, calc(100% - 520px));
		border-left: 1px solid var(--border-default);
	}

	section {
		min-height: 245px;
	}

	section:last-child {
		min-height: 60px;
	}
</style>
