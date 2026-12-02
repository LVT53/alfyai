<script lang="ts">
import SettingsPage from "../settings/+page.svelte";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
</script>

<SettingsPage {data} surface="admin" />
