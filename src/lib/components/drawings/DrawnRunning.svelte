<script lang="ts">
import { LoaderCircle } from "@lucide/svelte";
import { t } from "$lib/i18n";
import DrawnBar from "./DrawnBar.svelte";
</script>

<div class="running">
	<span class="drawn-ic" style:--ic="8"><LoaderCircle size="100%" aria-hidden="true" /></span>
	<span>{$t('home.runningNow')}</span>
	<DrawnBar width="24%" tone="soft" />
	<span class="progress"><b></b></span>
</div>

<style>
	.running {
		display: flex;
		align-items: center;
		gap: calc(var(--u) * 5);
		min-height: calc(var(--u) * 14);
		font-size: calc(var(--u) * 7);
		color: var(--text-muted);
	}
	.running > :global(.drawn-ic) { color: var(--accent); }
	.progress {
		margin-inline-start: auto;
		width: calc(var(--u) * 34);
		height: calc(var(--u) * 3);
		border-radius: var(--radius-full);
		background: var(--surface-overlay);
	}
	.progress b {
		display: block;
		width: 62%;
		height: 100%;
		border-radius: inherit;
		background: var(--accent);
	}
</style>
