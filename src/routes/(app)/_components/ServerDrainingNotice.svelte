<script lang="ts">
import { Loader } from "@lucide/svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";

let {
	visible,
}: {
	visible: boolean;
} = $props();
</script>

{#if visible}
	<Notice shape="float" role="status" testId="server-draining-notice"
		title={$t("serverDraining.title")} text={$t("serverDraining.description")}>
		{#snippet icon()}<Loader size={18} class="animate-spin motion-reduce:animate-none" />{/snippet}
	</Notice>
{/if}
