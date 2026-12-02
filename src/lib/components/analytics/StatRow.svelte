<script lang="ts">
import type { Snippet } from "svelte";
let { children, cols }: { children: Snippet; cols?: number } = $props();
</script>
<div class="stat-row" style:--cols={cols}>{@render children()}</div>
