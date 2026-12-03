<script lang="ts" generics="Id extends string">
import type { Snippet } from "svelte";
import { spotlightTarget } from "$lib/actions/spotlight";
import type { SpotlightId } from "$lib/app-places";

let {
	items,
	value = $bindable(),
	ariaLabel,
	size = "default",
	equal = false,
	immediateLabels = false,
	tabs = false,
	testId,
	option,
	spotlight,
	onChange,
}: {
	items: readonly {
		id: Id;
		label: string;
		controlId?: string;
		panelId?: string;
		testId?: string;
	}[];
	equal?: boolean;
	immediateLabels?: boolean;
	tabs?: boolean;
	testId?: string;
	option?: Snippet<[Id]>;
	value: Id;
	ariaLabel: string;
	size?: "default" | "sm";
	spotlight?: SpotlightId;
	onChange?: (next: Id) => void;
} = $props();

let track = $state<HTMLDivElement>();
let pill = $state<{ x: number; width: number }>();
const currentIndex = $derived(items.findIndex((item) => item.id === value));

function choose(id: Id) {
	if (id === value) return;
	if (onChange) onChange(id);
	else value = id;
}

function navigate(event: KeyboardEvent, index: number) {
	const last = items.length - 1;
	let next: number;
	switch (event.key) {
		case "ArrowRight":
		case "ArrowDown":
			next = index === last ? 0 : index + 1;
			break;
		case "ArrowLeft":
		case "ArrowUp":
			next = index === 0 ? last : index - 1;
			break;
		case "Home":
			next = 0;
			break;
		case "End":
			next = last;
			break;
		default:
			return;
	}
	const option = items[next];
	if (!option) return;
	event.preventDefault();
	track?.querySelectorAll<HTMLButtonElement>("button")[next]?.focus();
	choose(option.id);
}

$effect(() => {
	const node = track;
	const index = currentIndex;
	// Reobserve when the keyed options change, even if the selected index stays put.
	if (!node || !items.length || index < 0) {
		pill = undefined;
		return;
	}
	const buttons = node.querySelectorAll<HTMLButtonElement>("button");
	const selected = buttons[index];
	if (!selected) return;

	function measure() {
		if (!selected.offsetWidth) return;
		pill = { x: selected.offsetLeft, width: selected.offsetWidth };
	}
	measure();
	if (typeof ResizeObserver === "undefined") return;
	const observer = new ResizeObserver(measure);
	observer.observe(node);
	for (const button of buttons) observer.observe(button);
	return () => observer.disconnect();
});
</script>

<div
	bind:this={track}
	class="seg"
	class:seg--sm={size === "sm"}
	class:seg--equal={equal}
	class:seg--immediate-labels={immediateLabels}
	data-testid={testId}
	class:seg--sliding={pill}
	style:--seg-x={pill ? `${pill.x}px` : undefined}
	style:--seg-w={pill ? `${pill.width}px` : undefined}
	role={tabs ? "tablist" : "group"}
	aria-label={ariaLabel}
	use:spotlightTarget={spotlight}
>
	{#each items as item, index (item.id)}
		<button
			type="button"
			class="seg-option"
			role={tabs ? "tab" : undefined}
			id={item.controlId}
			data-testid={item.testId}
			aria-controls={item.panelId}
			aria-selected={tabs ? value === item.id : undefined}
			aria-pressed={tabs ? undefined : value === item.id}
			tabindex={index === Math.max(0, currentIndex) ? 0 : -1}
			onclick={() => choose(item.id)}
			onkeydown={(event) => navigate(event, index)}
		>
			{#if option}
				{@render option(item.id)}
			{:else}
				{item.label}
			{/if}
		</button>
	{/each}
</div>
