<script lang="ts">
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import Menu from "$lib/components/ui/Menu.svelte";

let dialogOpen = $state(false);
let menuOpen = $state(false);
let trigger = $state<HTMLButtonElement>();
let selected = $state(false);

function choose() {
	selected = true;
	menuOpen = false;
	trigger?.focus();
}
</script>

<button type="button" class="btn-primary" onclick={() => (dialogOpen = true)}>Open the dialog</button>
{#if dialogOpen}
	<DialogShell title="Menu in a dialog" phonePresentation="sheet" description="Choose a project." onClose={() => (dialogOpen = false)}>
		<button type="button" class="btn-secondary" bind:this={trigger}
			aria-haspopup="menu" aria-expanded={menuOpen}
			onclick={() => (menuOpen = !menuOpen)}>Project options</button>
		{#if selected}<p role="status">Project selected</p>{/if}
		<Menu open={menuOpen} {trigger} label="Project options" onClose={() => (menuOpen = false)}>
			<button type="button" class="menu-item" role="menuitem" onclick={choose}>Choose project</button>
		</Menu>
		{#snippet footer()}
			<button type="button" class="btn-secondary" onclick={() => (dialogOpen = false)}>Cancel</button>
		{/snippet}
	</DialogShell>
{/if}
