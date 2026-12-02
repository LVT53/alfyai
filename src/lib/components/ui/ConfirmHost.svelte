<script lang="ts">
import { beforeNavigate } from "$app/navigation";
import { onDestroy } from "svelte";
import { confirmation, settleConfirmation } from "$lib/client/confirm-dialog";
import ConfirmDialog from "./ConfirmDialog.svelte";

beforeNavigate(() => settleConfirmation(false));
onDestroy(() => settleConfirmation(false));
</script>

{#if $confirmation}
	{@const request = $confirmation}
	{#key request}
		<ConfirmDialog
			title={request.title}
			message={request.message}
			confirmText={request.confirmText}
			confirmVariant={request.danger ? "danger" : "primary"}
			initialFocus={request.danger ? "cancel" : "confirm"}
			onConfirm={() => settleConfirmation(true, request)}
			onCancel={() => settleConfirmation(false, request)}
		/>
	{/key}
{/if}
