<script lang="ts">
import type { Snippet } from "svelte";

let { index, children }: { index: Snippet; children: Snippet } = $props();
</script>

<div class="section-layout">
	{@render index()}
	<div class="section-body">
		{@render children()}
	</div>
</div>
