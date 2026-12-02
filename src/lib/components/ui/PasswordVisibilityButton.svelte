<script lang="ts">
import { Eye, EyeOff } from "@lucide/svelte";
import { t } from "$lib/i18n";

let {
	shown = $bindable(false),
	disabled = false,
	pressedState = false,
}: { shown: boolean; disabled?: boolean; pressedState?: boolean } = $props();
</script>

<button
	type="button"
	class="btn-icon-bare input-trailing"
	onclick={() => (shown = !shown)}
	aria-label={shown && !pressedState ? $t("settings_hidePassword") : $t("settings_showPassword")}
	aria-pressed={pressedState ? shown : undefined}
	title={shown ? $t("settings_hidePassword") : $t("settings_showPassword")}
	{disabled}
>
	{#if shown}
		<EyeOff size={18} strokeWidth={2} aria-hidden="true" />
	{:else}
		<Eye size={18} strokeWidth={2} aria-hidden="true" />
	{/if}
</button>
