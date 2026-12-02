<script lang="ts">
import { t } from "$lib/i18n";
</script>

<div class="preview-loading" role="status">
	<span class="sr-only">{$t("filePreview.loading")}</span>
	<div class="preview-page-skeleton" aria-hidden="true">
		<span></span><span></span><span></span><span></span>
	</div>
</div>

<style>
	.preview-loading {
		display: grid;
		justify-items: center;
		width: 100%;
		padding: 1.5rem;
	}

	.preview-page-skeleton {
		display: grid;
		align-content: start;
		gap: 0.85rem;
		width: min(100%, 30rem);
		aspect-ratio: 1 / 1.414;
		padding: 10%;
		border: 1px solid var(--border-default);
		border-radius: var(--radius-md);
		background: var(--surface-elevated);
	}

	.preview-page-skeleton span {
		height: 0.75rem;
		border-radius: 999px;
		background: var(--surface-overlay);
	}

	.preview-page-skeleton span:first-child,
	.preview-page-skeleton span:last-child {
		width: 55%;
	}
</style>
