<script lang="ts">
import { ShieldAlert } from "@lucide/svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";

let {
	visible,
	alertCount = 0,
	onSignIn,
}: {
	visible: boolean;
	alertCount?: number;
	onSignIn: () => void;
} = $props();
</script>

{#if visible}
	<Notice shape="band" tone="warning" role="alert" testId="session-expired-notice"
		title={$t("sessionExpired.title")} text={$t("sessionExpired.description")} attention={alertCount}>
		{#snippet icon()}<ShieldAlert size={18} />{/snippet}
		{#snippet action()}
			<button type="button" class="btn-primary btn-sm" onclick={onSignIn} data-testid="session-expired-sign-in">
				{$t("sessionExpired.action")}
			</button>
		{/snippet}
	</Notice>
{/if}
