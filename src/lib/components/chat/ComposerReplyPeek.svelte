<script lang="ts">
import { CircleAlert, Sparkles } from "@lucide/svelte";
import { t } from "$lib/i18n";

let {
	failed,
	text,
	retry,
	onOpenChat,
}: {
	failed: boolean;
	text: string;
	retry?: (() => void) | undefined;
	onOpenChat?: (() => void) | undefined;
} = $props();
</script>

<div class="composer-peek" class:is-error={failed} data-testid="composer-reply-peek">
	{#if failed}
		<CircleAlert size={16} aria-hidden="true" />
		<p class="composer-peek-text" role="status">{$t('chat.replyPeek.failed')}</p>
		{#if retry}
			<button class="btn-ghost btn-sm" type="button" onclick={retry}>{$t('common.tryAgain')}</button>
		{/if}
	{:else}
		<Sparkles size={16} aria-hidden="true" />
		<p class="composer-peek-text" role="status" title={text}><strong>Alfy:</strong> {text}</p>
	{/if}
	{#if onOpenChat && (!failed || !retry)}
		<button class="btn-ghost btn-sm" type="button" onclick={onOpenChat}>{$t('chat.replyPeek.openChat')}</button>
	{/if}
</div>
