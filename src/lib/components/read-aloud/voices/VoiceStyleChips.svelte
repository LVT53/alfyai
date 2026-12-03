<script lang="ts">
/** The seven styles (spec §4.6) as chips; the one the knobs match is pressed. */
import { t } from "$lib/i18n";
import {
	type Knobs,
	matchingStyle,
	STYLES,
	type StyleKey,
} from "$lib/shared/read-aloud/voice-knobs";

let {
	knobs,
	onPick,
}: {
	knobs: Knobs;
	onPick: (style: StyleKey) => void;
} = $props();

const matched = $derived(matchingStyle(knobs));
</script>

<div class="voice-styles" role="group" aria-label={$t("readAloud.editor.style")}>
	{#each STYLES as style (style.key)}
		<button
			type="button"
			class="chip voice-style"
			aria-pressed={matched === style.key}
			onclick={() => onPick(style.key)}
		>
			{$t(`readAloud.style.${style.key}`)}
		</button>
	{/each}
</div>

<style>
	.voice-styles {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
</style>
