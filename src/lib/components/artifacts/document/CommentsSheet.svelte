<script lang="ts">
import type { ComponentProps } from "svelte";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import { t } from "$lib/i18n";
import MarginPanel from "./MarginPanel.svelte";

let { onClose, ...notes }: Omit<ComponentProps<typeof MarginPanel>, "layout" | "onClose"> & { onClose: () => void } = $props();

function handleGotoAnchor(blockId: string, from: number, to: number) {
	notes.onGotoAnchor?.(blockId, from, to);
	onClose();
}
</script>

<DialogShell title={$t('artifacts.document.note.title')} phonePresentation="sheet" zIndexClass="z-menu" {onClose}>
	<MarginPanel {...notes} layout="grouped" onGotoAnchor={handleGotoAnchor} />
</DialogShell>
