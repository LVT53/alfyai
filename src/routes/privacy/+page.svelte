<script lang="ts">
import PublicPage from "$lib/components/layout/PublicPage.svelte";
import PrivacyPolicy from "$lib/components/legal/PrivacyPolicy.svelte";
import { t } from "$lib/i18n";

let scrollRoot = $state<HTMLDivElement>();
</script>

<svelte:head>
	<title>{$t("legal.privacy.title")} — AlfyAI</title>
</svelte:head>

<!-- Keep this as the one public policy surface (ADR 0044, Decision 5). -->
<PublicPage width="read" bind:scrollRoot>
	<PrivacyPolicy {scrollRoot} />
</PublicPage>
