<script lang="ts">
import { t } from "$lib/i18n";
import { Eye, EyeOff } from "@lucide/svelte";
import type { HTMLInputAttributes } from "svelte/elements";

let {
	id,
	label,
	value = $bindable(""),
	shown = $bindable(false),
	autocomplete,
	placeholder = "",
}: {
	id: string;
	label: string;
	value: string;
	shown: boolean;
	autocomplete?: HTMLInputAttributes["autocomplete"];
	placeholder?: string;
} = $props();
</script>

<div class="field">
	<label class="field-label" for={id}>{label}</label>
	<div class="input-wrap">
		<input
			{id}
			type={shown ? 'text' : 'password'}
			class="input"
			bind:value
			{autocomplete}
			{placeholder}
		/>
		<button
			type="button"
			class="btn-icon-bare input-trailing"
			onclick={() => (shown = !shown)}
			aria-label={shown ? $t('settings_hidePassword') : $t('settings_showPassword')}
			title={shown ? $t('settings_hidePassword') : $t('settings_showPassword')}
		>
			{#if shown}
				<EyeOff size={18} strokeWidth={2} aria-hidden="true" />
			{:else}
				<Eye size={18} strokeWidth={2} aria-hidden="true" />
			{/if}
		</button>
	</div>
</div>
