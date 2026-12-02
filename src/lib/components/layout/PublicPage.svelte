<script lang="ts">
import type { Snippet } from "svelte";
import { page } from "$app/state";
import LogoMark from "$lib/components/chat/LogoMark.svelte";
import { t } from "$lib/i18n";
import { uiLanguage, type UiLanguage } from "$lib/stores/settings";

let {
	children,
	placement,
	width,
	showSignIn = false,
	scrollRoot = $bindable(),
}: {
	children: Snippet;
	placement?: "top" | "center";
	width?: "wide" | "read";
	showSignIn?: boolean;
	scrollRoot?: HTMLDivElement;
} = $props();

function languageHref(language: UiLanguage): string {
	const search = new URLSearchParams(page.url.searchParams);
	search.set("lang", language);
	return `?${search}`;
}
</script>

<div class={["public-page", width && `public-page--${width}`]} bind:this={scrollRoot}>
	<header class="public-bar">
		<div class="public-bar-inner">
			<a class="public-brand" href={page.data?.publicUserIsSignedIn ? "/" : "/about"}>
				<LogoMark size={20} />
				<span class="public-wordmark">AlfyAI</span>
			</a>
			<div class="public-bar-end">
				{#if showSignIn}
					<a class="btn-secondary btn-sm public-sign-in" href="/login">{$t("login.signIn")}</a>
				{/if}
				<div class="public-lang" role="group" aria-label={$t("public.language.label")}>
					<a
						class="public-lang-option"
						href={languageHref("en")}
						lang="en"
						hreflang="en"
						aria-current={$uiLanguage === "en" ? "true" : undefined}
						data-sveltekit-reload
						data-sveltekit-preload-data="false"
					>{$t("public.language.en")}</a>
					<a
						class="public-lang-option"
						href={languageHref("hu")}
						lang="hu"
						hreflang="hu"
						aria-current={$uiLanguage === "hu" ? "true" : undefined}
						data-sveltekit-reload
						data-sveltekit-preload-data="false"
					>{$t("public.language.hu")}</a>
				</div>
			</div>
		</div>
	</header>

	<main class={["public-main", placement && `public-main--${placement}`]}>
		<div class="public-column">
			{@render children()}
		</div>
	</main>

	<footer class="public-foot">
		<nav class="public-foot-inner" aria-label={$t("public.foot.label")}>
			<a class="public-foot-link" href="/about" aria-current={page.url.pathname === "/about" ? "page" : undefined}>{$t("public.foot.about")}</a>
			<a class="public-foot-link" href="/privacy" aria-current={page.url.pathname === "/privacy" ? "page" : undefined}>{$t("public.foot.privacy")}</a>
		</nav>
	</footer>
</div>
