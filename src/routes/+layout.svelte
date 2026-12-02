<script lang="ts">
import "../app.css";
import { onMount, untrack } from "svelte";
import { uiLanguage } from "$lib/stores/settings";
import { initTheme } from "$lib/stores/theme";
import type { LayoutProps } from "./$types";

let { data, children }: LayoutProps = $props();

// Each synchronous server render and hydration seeds its own first frame.
uiLanguage.set(untrack(() => data.publicUiLanguage ?? "en"));

$effect.pre(() => {
	if (data.publicUiLanguage) uiLanguage.set(data.publicUiLanguage);
});

$effect(() => {
	document.documentElement.lang = $uiLanguage;
});

onMount(() => {
	initTheme();
});
</script>

{@render children()}
