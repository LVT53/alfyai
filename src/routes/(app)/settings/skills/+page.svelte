<script lang="ts">
import SettingsPage from "../+page.svelte";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();
</script>

<SettingsPage {data} surface="skills" />
