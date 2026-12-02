<script lang="ts">
import { CircleAlert, WifiOff } from "@lucide/svelte";
import Notice from "$lib/components/ui/Notice.svelte";
import { t } from "$lib/i18n";

let {
	error,
	canRetry,
	onRetry,
	onClose,
	onEdit,
	onKeep,
	offline = false,
	testId,
}: {
	error: string;
	canRetry: boolean;
	onRetry?: () => void;
	onClose?: () => void;
	onEdit?: () => void | Promise<void>;
	onKeep?: () => void;
	offline?: boolean;
	testId?: string;
} = $props();
</script>

<Notice
	shape="inline"
	tone={offline ? "warning" : "error"}
	role={offline ? "status" : "alert"}
	title=""
	text={error}
	close={onClose && { label: $t("common.close"), onclick: onClose }}
	{testId}
>
	{#snippet icon()}
		{#if offline}
			<WifiOff size={16} aria-hidden="true" />
		{:else}
			<CircleAlert size={16} aria-hidden="true" />
		{/if}
	{/snippet}
	{#snippet action()}
				{#if canRetry}
					<button type="button" class="btn-secondary btn-sm" onclick={onRetry}>{$t("common.tryAgain")}</button>
				{/if}
				{#if onEdit}
					<button type="button" class="btn-secondary btn-sm" onclick={onEdit}>{$t("messageBubble.editMessage")}</button>
				{/if}
				{#if onKeep}
					<button type="button" class="btn-secondary btn-sm" onclick={onKeep}>{$t("chat.keepWhatsThere")}</button>
				{/if}
	{/snippet}
</Notice>
