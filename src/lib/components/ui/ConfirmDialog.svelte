<script lang="ts">
import type { Snippet } from "svelte";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import { t } from "$lib/i18n";

let {
	title,
	message,
	children,
	confirmText = undefined,
	cancelText = undefined,
	confirmVariant = "primary",
	initialFocus,
	onConfirm,
	onCancel,
	zIndexClass = "z-panel-dialog",
}: {
	title: string;
	message: string;
	children?: Snippet;
	confirmText?: string;
	cancelText?: string;
	confirmVariant?: "primary" | "danger";
	/** Overrides the safe initial focus for this variant. */
	initialFocus?: "confirm" | "cancel";
	onConfirm?: () => void;
	onCancel?: () => void;
	zIndexClass?: string;
} = $props();
let confirmBtnRef = $state<HTMLButtonElement | undefined>(undefined);
let cancelBtnRef = $state<HTMLButtonElement | undefined>(undefined);

function handleConfirm() {
	onConfirm?.();
}

function handleCancel() {
	onCancel?.();
}

$effect(() => {
	const focus =
		initialFocus ?? (confirmVariant === "danger" ? "cancel" : "confirm");
	const target = focus === "cancel" ? cancelBtnRef : confirmBtnRef;
	if (target) {
		target.focus();
	}
});
</script>

<DialogShell title={title} description={message} onClose={handleCancel} {zIndexClass}>
	{@render children?.()}
	<div class="dialog-actions">
		<button
			bind:this={cancelBtnRef}
			type="button"
			class="btn-secondary"
			onclick={handleCancel}
		>
			{cancelText ?? $t('common.cancel')}
		</button>
		<button
			data-testid="confirm-delete"
			bind:this={confirmBtnRef}
			type="button"
			class={confirmVariant === 'danger' ? 'btn-danger btn-solid' : 'btn-primary'}
			onclick={handleConfirm}
		>
			{confirmText ?? $t('common.confirm')}
		</button>
	</div>
</DialogShell>
