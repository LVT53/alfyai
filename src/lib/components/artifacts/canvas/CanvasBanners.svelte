<script lang="ts">
/**
 * The notices above a board about its own saving: blocks that could not be read and
 * were left out, blocks where the reader's own version was kept over a newer one, no
 * connection, a save that failed, someone else's change, a board too large to keep. Each is the exception, so they load on demand
 * (`CanvasEditor.svelte` fetches this the first time one is due) and a board that
 * saves quietly never carries the words for any of them.
 */
import { t } from "$lib/i18n";

let {
	banner,
	droppedCount,
	missingBlocks = [],
	onretry,
	onreload,
	ondismiss,
	ondismissmissing,
}: {
	/** The saving problem the board is in, if any. */
	banner: "offline" | "failed" | "conflict" | "tooLarge" | null;
	/** How many blocks were left out on load (0: none, no notice). */
	droppedCount: number;
	/** How many blocks a newer version of the board and the reader's own step had both changed, the reader's version standing (0: none, no notice). */
	/** The blocks a picture of the board drew as a card, by name (none: no notice). */
	missingBlocks?: string[];
	onretry: () => void;
	onreload: () => void;
	/** The reader dismissed the notice about blocks left out. */
	ondismiss: () => void;
	/** The reader dismissed the notice about the blocks whose own version was kept. */
	/** The reader dismissed the notice about blocks a picture drew as a card. */
	ondismissmissing?: () => void;
} = $props();
</script>

{#if missingBlocks.length > 0}
	<div class="notice notice--card notice--warning notice--compact" role="status" data-testid="canvas-export-missing">
		<span class="notice-text">
			{$t("artifacts.canvas.exportMissingPosters", {
				count: missingBlocks.length,
				names: missingBlocks.join(", "),
			})}
		</span>
		<button type="button" class="btn-secondary btn-sm" onclick={ondismissmissing}>
			{$t("artifacts.canvas.dismiss")}
		</button>
	</div>
{/if}
{#if droppedCount > 0}
	<div class="notice notice--card notice--warning notice--compact" role="status" data-testid="canvas-dropped-notice">
		<span class="notice-text">{$t("artifacts.canvas.blockDropped", { count: droppedCount })}</span>
		<button type="button" class="btn-secondary btn-sm" onclick={ondismiss}>
			{$t("artifacts.canvas.dismiss")}
		</button>
	</div>
{/if}
{#if banner === "offline"}
	<div class="notice notice--card notice--warning notice--compact" role="alert" data-testid="canvas-offline">
		<span class="notice-text">{$t("artifacts.canvas.offline")}</span>
	</div>
{:else if banner === "failed"}
	<div class="notice notice--card notice--warning notice--compact" role="alert" data-testid="canvas-save-failed">
		<span class="notice-text">{$t("artifacts.canvas.saveFailed")}</span>
		<button type="button" class="btn-secondary btn-sm" onclick={onretry}>
			{$t("artifacts.canvas.retry")}
		</button>
	</div>
{:else if banner === "conflict"}
	<div class="notice notice--card notice--warning notice--compact" role="alert" data-testid="canvas-conflict">
		<span class="notice-text">{$t("artifacts.canvas.saveConflict")}</span>
		<button type="button" class="btn-secondary btn-sm" onclick={onreload}>
			{$t("artifacts.canvas.reload")}
		</button>
	</div>
{:else if banner === "tooLarge"}
	<div class="notice notice--card notice--warning notice--compact" role="alert" data-testid="canvas-too-large">
		<span class="notice-text">{$t("artifacts.canvas.tooLarge")}</span>
	</div>
{/if}
