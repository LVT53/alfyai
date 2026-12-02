<script lang="ts">
import { LoaderCircle } from "@lucide/svelte";
import type { HomeRunningJob } from "$lib/client/api/home";
import { t } from "$lib/i18n";

let { running, nowSeconds }: { running: HomeRunningJob; nowSeconds: number } =
	$props();
const seconds = $derived(Math.max(0, nowSeconds - running.startedAt));
const elapsed = $derived(
	seconds < 60
		? $t("home.runningElapsedSeconds", { seconds })
		: $t("home.runningElapsed", { minutes: Math.floor(seconds / 60) }),
);
</script>

<a class="running-line" href={`/chat/${running.conversationId}`} data-testid="home-running-line"
	aria-label={`${running.title}, ${running.phase}, ${$t('home.runningProgress', { percent: running.progressPercent })}, ${elapsed}`}>
	<LoaderCircle class="running-spinner" size={16} aria-hidden="true" />
	<span class="running-title">{running.title}</span>
	<span class="running-phase" data-testid="home-running-stage">· {running.phase}</span>
	<span class="progress progress--sm" data-kit role="progressbar"
		aria-valuenow={running.progressPercent} aria-valuemin={0} aria-valuemax={100}
		aria-label={$t('home.runningProgress', { percent: running.progressPercent })}
		style:--value={`${running.progressPercent}%`}>
		<span class="progress-bar"></span>
	</span>
	<span class="running-time">{elapsed}</span>
</a>

<style>
	.running-line {
		display: flex;
		align-items: center;
		min-width: 0;
		gap: 10px;
		min-height: 40px;
		padding: 0 12px;
		border-radius: var(--radius-control);
		font-size: var(--text-sm);
		color: var(--text-primary);
		text-decoration: none;
	}

	.running-line:hover { background: var(--surface-hover); }
	.running-line :global(.running-spinner) { flex: none; color: var(--accent); animation: spin 1s linear infinite; }
	.running-title, .running-phase { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
	.running-title { flex-shrink: 1; font-weight: 600; }
	.running-phase { flex: 1 1 0; color: var(--text-muted); }
	.running-time { flex: none; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
	.running-line .progress { display: block; flex: 0 0 84px; margin-inline-start: auto; }
	.running-line .progress-bar { display: block; }
	@keyframes spin { to { rotate: 360deg; } }
	@media (max-width: 767px) {
		.running-line { min-height: 44px; padding-inline: 4px; gap: 8px; }
		.running-line .progress { flex-basis: 32px; }
	}
	@media (prefers-reduced-motion: reduce) {
		.running-line :global(.running-spinner) { animation: none; }
	}
</style>
