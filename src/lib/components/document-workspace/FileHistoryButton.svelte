<script lang="ts">
import { Clock } from "@lucide/svelte";
import { t } from "$lib/i18n";

let { open, onclick }: { open: boolean; onclick: () => void } = $props();
let label = $derived(
	$t(open ? "artifacts.history.close" : "artifacts.history.title"),
);
</script>

<button
	type="button"
	class="btn-icon-bare"
	data-testid="artifact-history-button"
	aria-pressed={open}
	aria-label={label}
	title={label}
	{onclick}
>
	<Clock size={18} strokeWidth={2} aria-hidden="true" />
</button>
