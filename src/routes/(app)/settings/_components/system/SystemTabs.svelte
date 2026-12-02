<script lang="ts">
// The analytics kit's tab idiom, reused so Diagnostics and the Atlas card look
// like the rest of the product rather than inventing a third tab style.

let {
	tabs,
	active = $bindable(""),
	label,
	onselect = undefined,
}: {
	tabs: Array<{ id: string; label: string; badge?: string }>;
	active?: string;
	label: string;
	onselect?: ((id: string) => void) | undefined;
} = $props();

function select(id: string) {
	active = id;
	onselect?.(id);
}

function onkeydown(event: KeyboardEvent) {
	const index = tabs.findIndex((tab) => tab.id === active);
	if (index < 0) return;
	let next: number;
	switch (event.key) {
		case "ArrowRight":
			next = (index + 1) % tabs.length;
			break;
		case "ArrowLeft":
			next = (index - 1 + tabs.length) % tabs.length;
			break;
		case "Home":
			next = 0;
			break;
		case "End":
			next = tabs.length - 1;
			break;
		default:
			return;
	}
	event.preventDefault();
	const id = tabs[next].id;
	select(id);
	document.getElementById(`sys-tab-${id}`)?.focus();
}
</script>

<div class="tab-strip mb-3.5" role="tablist" aria-label={label} tabindex={-1} {onkeydown}>
	{#each tabs as tab (tab.id)}
		<div class="tab-strip-item" aria-current={active === tab.id ? "true" : undefined}>
		<button
			type="button"
			role="tab"
			class="tab-strip-main pr-3"
			id={`sys-tab-${tab.id}`}
			aria-selected={active === tab.id}
			aria-controls={`sys-tabpanel-${tab.id}`}
			tabindex={active === tab.id ? 0 : -1}
			onclick={() => select(tab.id)}
		>
			{tab.label}
			{#if tab.badge}
				<span class="ml-1 text-xs text-text-muted">{tab.badge}</span>
			{/if}
		</button>
		</div>
	{/each}
</div>
