<script lang="ts">
import { t } from "$lib/i18n";

let {
	pending,
	saving,
	invalid,
	error,
	refusalReason,
	onSave,
	onDiscard,
}: {
	pending: number;
	saving: boolean;
	invalid: number;
	error: boolean;
	refusalReason: string;
	onSave: () => void;
	onDiscard: () => void;
} = $props();
</script>

<div data-kit class="toolbar toolbar--dock" data-testid="system-save-bar" data-pending={pending} aria-busy={saving}>
	<div class="toolbar-count">
		<span role="status">{$t("admin.unsaved")}</span>
		{#if error}
			<p class="text-danger" role="alert">{refusalReason || $t("admin.saveFailed")}</p>
		{/if}
		{#if invalid > 0}
			<p class="text-danger" role="alert">
				{invalid === 1
					? $t("admin.system.invalidCount", { count: String(invalid) })
					: $t("admin.system.invalidCountPlural", { count: String(invalid) })}
			</p>
		{/if}
	</div>
	<button type="button" class="btn-secondary btn-sm" disabled={saving} onclick={onDiscard}>
		{$t("admin.discard")}
	</button>
	<button type="button" class="btn-primary btn-sm" data-testid="system-save" disabled={saving || invalid > 0} onclick={onSave}>
		{error ? $t("common.retry") : $t("common.save")}
	</button>
</div>
