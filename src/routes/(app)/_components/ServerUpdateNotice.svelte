<script lang="ts">
import { RefreshCw } from "@lucide/svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";

let {
	visible,
	held = false,
	onRefresh,
}: {
	visible: boolean;
	/**
	 * A message waits for the update: it has not reached the server, and a reload
	 * now would lose it. The notice stays down until this is false.
	 */
	held?: boolean;
	onRefresh: () => void;
} = $props();
</script>

{#if visible && !held}
	<Notice shape="float" tone="accent" role="status" testId="server-update-notice"
		title={$t("serverUpdate.title")} text={$t("serverUpdate.description")}>
		{#snippet icon()}<RefreshCw size={18} />{/snippet}
		{#snippet action()}
			<button type="button" class="btn-primary btn-sm" onclick={onRefresh}>
				{$t("serverUpdate.refresh")}
			</button>
		{/snippet}
	</Notice>
{/if}
