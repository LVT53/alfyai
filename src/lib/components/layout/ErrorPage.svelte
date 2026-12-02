<script lang="ts">
import {
	CircleHelp,
	Folder,
	MessageSquare,
	TriangleAlert,
} from "@lucide/svelte";
import { page } from "$app/state";
import LogoMark from "$lib/components/chat/LogoMark.svelte";
import { t } from "$lib/i18n";

let { publicFrame = false }: { publicFrame?: boolean } = $props();

let notFound = $derived(page.status === 404);
let chatMissing = $derived(notFound && page.error?.resource === "chat");
let projectMissing = $derived(notFound && page.error?.resource === "project");
let title = $derived(
	chatMissing
		? $t("errorPage.chatNotFoundTitle")
		: projectMissing
			? $t("errorPage.projectNotFoundTitle")
			: notFound
				? $t("errorPage.notFoundTitle")
				: $t("errorPage.title"),
);
let message = $derived(
	chatMissing || projectMissing
		? $t("errorPage.deletedMessage")
		: notFound
			? $t("errorPage.notFoundMessage")
			: $t("errorPage.message"),
);
let Icon = $derived(
	chatMissing
		? MessageSquare
		: projectMissing
			? Folder
			: notFound
				? CircleHelp
				: TriangleAlert,
);
</script>

<svelte:head>
	<title>{title}</title>
	<meta name="alfyai-route-error-status" content={String(page.status)} />
</svelte:head>

{#snippet actions()}
	<div class="empty-actions">
		{#if !notFound}
			<a href={page.url.href} class="btn-primary" data-sveltekit-reload data-sveltekit-preload-data="false">
				{$t("errorPage.reload")}
			</a>
		{/if}
		<a href="/" class={notFound ? "btn-primary" : "btn-secondary"}>
			{$t("errorPage.goHome")}
		</a>
	</div>
{/snippet}

{#if publicFrame}
	<div class="public-head">
		<span class="public-mark"><LogoMark size={44} /></span>
		<h1 class="public-title">{title}</h1>
		<p class="public-line">{message}</p>
	</div>
	{@render actions()}
{:else}
	<div class="empty empty--page" data-kit>
		<span class="empty-icon"><Icon size={22} strokeWidth={1.75} aria-hidden="true" /></span>
		<h1 class="empty-title">{title}</h1>
		<p class="empty-text">{message}</p>
		{@render actions()}
	</div>
{/if}
