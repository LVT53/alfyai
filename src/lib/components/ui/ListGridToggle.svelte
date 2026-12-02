<script lang="ts">
// List or Grid for a list of items (plan 2b Task 22 / 22b): two pressed-state
// icon buttons in one hairline pill. The pressed one is filled; colours change at
// once (no transition). The Knowledge Base's library and the chat panel's "What
// this chat made" both use it; each keeps its own choice (`list-view-preference.ts`).
import { LayoutGrid, List } from "@lucide/svelte";
import { t } from "$lib/i18n";
import type { ListView } from "$lib/utils/list-view-preference";

let {
	view,
	onChange,
	testIdPrefix,
}: {
	view: ListView;
	onChange: (view: ListView) => void;
	/** `<prefix>-list` and `<prefix>-grid` on the buttons, `<prefix>-toggle` on the group. */
	testIdPrefix: string;
} = $props();
</script>

<div
	class="seg pictures-seg" data-kit
	role="group"
	aria-label={$t('common.view.label')}
	data-testid="{testIdPrefix}-toggle"
>
	<button
		type="button"
		class="seg-option pictures-seg-option"
		aria-pressed={view === 'list'}
		aria-label={$t('common.view.list')}
		title={$t('common.view.list')}
		data-testid="{testIdPrefix}-list"
		onclick={() => onChange('list')}
	>
		<List size={15} strokeWidth={2} aria-hidden="true" />
	</button>
	<button
		type="button"
		class="seg-option pictures-seg-option"
		aria-pressed={view === 'grid'}
		aria-label={$t('common.view.grid')}
		title={$t('common.view.grid')}
		data-testid="{testIdPrefix}-grid"
		onclick={() => onChange('grid')}
	>
		<LayoutGrid size={15} strokeWidth={2} aria-hidden="true" />
	</button>
</div>

<style>
 .pictures-seg { flex: none; }
 .pictures-seg-option { min-width: var(--control-h); }
 @media (pointer: coarse) {
  .pictures-seg-option { min-width: 44px; }
 }
</style>
