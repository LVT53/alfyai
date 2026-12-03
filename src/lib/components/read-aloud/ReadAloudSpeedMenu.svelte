<script lang="ts">
/**
 * The player's speed chip and its menu (spec §4.3): six speeds, applied at once
 * with the pitch kept. The chip writes the speed in the UI language ("1,25×").
 */
import { tick } from "svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";

let { speed, onSelect }: { speed: number; onSelect: (v: number) => void } =
	$props();

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;

let open = $state(false);
let chip = $state<HTMLButtonElement | null>(null);
let items = $state<HTMLButtonElement[]>([]);

const format = $derived(
	(value: number) => `${new Intl.NumberFormat($uiLanguage).format(value)}×`,
);

async function show() {
	open = true;
	await tick();
	const current = (SPEEDS as readonly number[]).indexOf(speed);
	items[current >= 0 ? current : 1]?.focus();
}

function close(refocus: boolean) {
	open = false;
	if (refocus) chip?.focus();
}

function pick(value: number) {
	onSelect(value);
	close(true);
}
</script>

<div class="read-aloud-speed">
	<button
		bind:this={chip}
		type="button"
		class="btn-secondary btn-sm read-aloud-speed-chip tabular-nums"
		aria-haspopup="menu"
		aria-expanded={open}
		aria-label="{$t('readAloud.player.speed')}: {format(speed)}"
		data-widest={format(0.75)}
		onclick={() => (open ? close(false) : void show())}
	>
		<span class="read-aloud-speed-label">{format(speed)}</span>
	</button>
	<Menu {open} trigger={chip} label={$t("readAloud.player.speed")} onClose={() => close(false)}
		side="above" align="end" phonePresentation="anchored" focusOnOpen={false}>
		{#each SPEEDS as value, index (value)}
			<button
				bind:this={items[index]}
				type="button"
				role="menuitemradio"
				class="menu-item tabular-nums"
				aria-checked={value === speed}
				onclick={() => pick(value)}
				onkeydown={(event) => {
					if (event.key !== "Enter" && event.key !== " ") return;
					event.preventDefault();
					pick(value);
				}}
			>
				{format(value)}
			</button>
		{/each}
	</Menu>
</div>

<style>
	.read-aloud-speed {
		position: relative;
		display: inline-flex;
		flex: none;
	}

	.read-aloud-speed-chip {
		display: inline-grid;
		place-items: center;
	}

	/* The widest speed, unseen in the same cell, sizes the chip: it never changes
	   width with the speed, so the scrubber's notches never move. */
	.read-aloud-speed-label,
	.read-aloud-speed-chip::before {
		grid-area: 1 / 1;
	}

	.read-aloud-speed-chip::before {
		content: attr(data-widest);
		visibility: hidden;
	}

</style>
