<script lang="ts">
import PasswordVisibilityButton from "$lib/components/ui/PasswordVisibilityButton.svelte";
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
		<PasswordVisibilityButton bind:shown />
	</div>
</div>
