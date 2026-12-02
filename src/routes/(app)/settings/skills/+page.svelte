<script lang="ts">
import { ChevronLeft } from "@lucide/svelte";
import { afterNavigate } from "$app/navigation";
import { t } from "$lib/i18n";
import UserSkillsSettingsSurface from "../_components/UserSkillsSettingsSurface.svelte";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
let arrivedFromSettings = $state(false);

afterNavigate(({ from, type }) => {
	if (type !== "popstate")
		arrivedFromSettings = from?.url.pathname === "/settings";
});

function returnToSettings(event: MouseEvent) {
	if (
		!arrivedFromSettings ||
		event.metaKey ||
		event.ctrlKey ||
		event.altKey ||
		event.shiftKey
	)
		return;
	event.preventDefault();
	history.back();
}
</script>

<svelte:head>
	<title>{$t("settings_skillsManagerTitle")}</title>
</svelte:head>

<div class="flex h-full min-h-0 flex-1 flex-col overflow-y-auto" data-page-column>
	<main class="skills-page" data-testid="skills-fullview">
		<a href="/settings#assistant" class="btn-ghost mb-4" onclick={returnToSettings}>
			<ChevronLeft size={18} strokeWidth={2} aria-hidden="true" />
			{$t("settings")}
		</a>
		<UserSkillsSettingsSurface skillsEnabled={data.skillsEnabled} skillId={data.skillId} />
	</main>
</div>

<style>
	.skills-page {
		container-type: inline-size;
		width: 100%;
		max-width: calc(880px + 2 * var(--space-lg));
		margin-inline: auto;
		padding: var(--space-lg);
	}

	@media (max-width: 639px) {
		.skills-page { padding: var(--space-md); }
	}
</style>
