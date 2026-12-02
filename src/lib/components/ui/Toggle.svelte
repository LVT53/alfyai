<script lang="ts">
let {
	checked = $bindable(false),
	disabled = false,
	ariaLabel,
	onChange,
	id,
	"data-testid": testId,
}: {
	checked?: boolean;
	disabled?: boolean;
	ariaLabel: string;
	onChange?: (next: boolean) => void;
	id?: string;
	"data-testid"?: string;
} = $props();
</script>

<button
	{id}
	data-testid={testId}
	type="button"
	role="switch"
	aria-checked={checked}
	aria-label={ariaLabel}
	class="switch"
	{disabled}
	onclick={() => {
		if (disabled) return;
		onChange?.(!checked);
	}}
></button>
