<script lang="ts">
import { t } from "$lib/i18n";
import { parseVideoVersionBody, type VideoVersionBody } from "$lib/shared/artifacts/video-body";
import type { HistoryPreviewProps } from "../history/history-previews";
import { versionBody } from "../history/version-bodies";
import VideoPlayer from "./VideoPlayer.svelte";

let {
	artifactId, conversationId, versionId, baseVersionId, nowVersionId, nowHash,
	compare, label, onState,
}: HistoryPreviewProps = $props();

let clips = $state.raw<VideoVersionBody[]>([]);
let status = $state<"loading" | "ready" | "error">("loading");
const captions = $derived(compare === "now"
	? [$t("artifacts.image.history.then"), $t("artifacts.history.now")]
	: [$t("artifacts.image.card.after"), $t("artifacts.image.card.before")]);

$effect(() => {
	const request = { artifactId, conversationId, nowVersionId, nowHash };
	const ids = baseVersionId && baseVersionId !== versionId ? [versionId, baseVersionId] : [versionId];
	let active = true;
	clips = [];
	status = "loading";
	onState({status: "loading", changeCount: 0});

	async function load() {
		try {
			const bodies = await Promise.all(ids.map(async (id) => {
				const stored = await versionBody({...request, versionId: id});
				const body = parseVideoVersionBody(stored);
				if (!body) throw new Error("Unreadable video version");
				return body;
			}));
			if (!active) return;
			clips = bodies;
			status = "ready";
			onState({status: "ready", changeCount: 0});
		} catch {
			if (!active) return;
			status = "error";
			onState({status: "error", changeCount: 0});
		}
	}
	void load();
	return () => {active = false};
});
</script>

<section aria-label={label} data-testid="video-version-preview" data-status={status}>
	{#if status === "loading"}
		<p role="status">{$t("artifacts.video.panel.loading")}</p>
	{:else if status === "error"}
		<p role="alert">{$t("artifacts.history.previewError")}</p>
	{:else}
		{#each clips as clip, index (index)}
			{@const caption = clips.length === 1 ? label : captions[index]}
			<figure>
				<figcaption>{caption}</figcaption>
				<div class="clip" style:aspect-ratio={clip.width / clip.height}>
					<VideoPlayer fileId={clip.fileId} posterFileId={clip.posterFileId} {conversationId} title={caption}/>
				</div>
			</figure>
		{/each}
	{/if}
</section>

<style>
	section {
		display: grid;
		align-content: start;
		gap: var(--space-md);
		padding: var(--space-md);
		min-height: 0;
		overflow: auto;
	}

	figure {
		margin: 0;
		min-width: 0;
	}

	figcaption {
		margin-bottom: var(--space-xs);
		font-size: var(--text-sm);
		color: var(--text-secondary);
	}

	.clip {
		width: 100%;
		min-height: 8rem;
		max-height: 54vh;
		border-radius: var(--radius-control);
		overflow: hidden;
	}
</style>
