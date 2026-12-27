<script lang="ts">
// A state in words with its icon: the colour only repeats what both say.
import type { Component } from "svelte";
import { t, type I18nKey } from "$lib/i18n";

let {
	words,
	testId,
}: {
	words: { label: I18nKey; icon: Component; tone: string };
	testId?: string;
} = $props();
const Icon = $derived(words.icon);
</script>

<span class={`chip chip--status chip--${words.tone}`} data-testid={testId}>
	<Icon size={12} strokeWidth={2} aria-hidden="true" />
	{$t(words.label)}
</span>
