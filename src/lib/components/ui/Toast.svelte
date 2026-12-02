<script lang="ts">
import { CircleAlert, CircleCheck, X } from "@lucide/svelte";
import { fly } from "svelte/transition";
import { t } from "$lib/i18n";
import { dismissToast, toasts } from "$lib/stores/toast";
import {
	MOTION_DURATION,
	MOTION_EASE,
	reducedMotionAware,
} from "$lib/utils/motion";
import { toastExit } from "./toast-motion";

import { observeToastOffset } from "$lib/utils/toast-offset";

let region = $state<HTMLDivElement>();
const hasToasts = $derived($toasts.length > 0);
$effect(() => {
	if (region && hasToasts) return observeToastOffset(region);
});

const flyIn = reducedMotionAware(fly);

function exitToast(node: HTMLElement) {
	const transition = toastExit(node);
	// The fading entry can stay painted at its old position while the active
	// rows stack in its place. Svelte already makes the exiting entry inert.
	if (transition.duration) {
		node.style.setProperty("--toast-exit-top", `${node.offsetTop}px`);
		node.classList.add("toast--leaving");
	}
	return transition;
}
</script>

<div class="toast-region z-toast" bind:this={region} data-testid="toast-region">
	{#each $toasts as toast (toast.id)}
		<div
			class="toast"
			class:toast--success={toast.type === 'success'}
			class:toast--error={toast.type === 'error'}
			role={toast.type === 'error' ? 'alert' : 'status'}
			data-testid="toast-entry"
			data-toast-type={toast.type}
			in:flyIn={{ y: 12, duration: MOTION_DURATION.emphasis, easing: MOTION_EASE.emphasis }}
			out:exitToast
		>
			{#if toast.type === 'success'}
				<CircleCheck size={18} strokeWidth={2} class="toast-icon" aria-hidden="true" />
			{:else}
				<CircleAlert size={18} strokeWidth={2} class="toast-icon" aria-hidden="true" />
			{/if}
			<p class="toast-text">{toast.message}</p>
			{#if toast.actionLabel && toast.onAction}
				<button
					type="button"
					class="btn-secondary btn-sm toast-action"
					onclick={() => {
						dismissToast(toast.id, "action");
						toast.onAction?.();
					}}
				>
					{toast.actionLabel}
				</button>
			{/if}
			<button
				type="button"
				class="btn-icon-bare btn-sm toast-close"
				aria-label={$t('common.close')}
				onclick={() => dismissToast(toast.id)}
			>
				<X size={16} strokeWidth={2} aria-hidden="true" />
			</button>
		</div>
	{/each}
</div>
