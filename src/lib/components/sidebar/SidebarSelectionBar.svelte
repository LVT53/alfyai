<script lang="ts">
import {
	Folder,
	FolderInput,
	ListChecks,
	Pin,
	PinOff,
	Trash2,
	X,
} from "@lucide/svelte";
import type { Project } from "$lib/server/services/projects";
import { t } from "$lib/i18n";
import Menu from "../ui/Menu.svelte";
import { isKeyboardFocused } from "$lib/utils/focus-visible";

// The bar of a sidebar selection: what is selected, and what to do with it.
// An event emitter, like the rows: `ConversationList` owns the selection and
// the bulk calls, and tells the bar what to show (`busy` while a call runs).
let {
	count,
	canSelectAll,
	pinAction,
	projects,
	canRemoveFromProject,
	busy = false,
	onClose,
	onSelectAll,
	onPin,
	onMove,
	onDelete,
}: {
	count: number;
	canSelectAll: boolean;
	pinAction: "pin" | "unpin";
	projects: Project[];
	canRemoveFromProject: boolean;
	busy?: boolean;
	onClose?: () => void;
	onSelectAll?: () => void;
	onPin?: () => void;
	onMove?: (payload: { projectId: string | null }) => void;
	onDelete?: () => void;
} = $props();

// 28px boxes (the app's 44px touch size takes over below 768px through
// `.btn-icon-bare`), shrink-proof so the count is what gives way in a narrow
// sidebar, and dimmed while a bulk action runs.
const buttonClass =
	"btn-icon-bare flex min-h-[28px] min-w-[28px] shrink-0 cursor-pointer items-center justify-center rounded-md text-icon-muted transition-colors duration-150 enabled:hover:bg-surface-page enabled:hover:text-icon-primary enabled:hover:opacity-100 focus-visible:bg-surface-page focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40";

let toolbarRef = $state<HTMLDivElement | undefined>(undefined);
let moveOpen = $state(false);
let moveButtonRef = $state<HTMLButtonElement | undefined>(undefined);
const canMove = $derived(projects.length > 0 || canRemoveFromProject);
const pinLabel = $derived(
	pinAction === "unpin"
		? $t("sidebar.unpinFromSidebar")
		: $t("sidebar.pinToSidebar"),
);

// The bar is one stop in the Tab order, as a toolbar is: the button that last
// had the focus holds it, and the others are reached with the arrow keys. A
// button that is switched off cannot hold it, so what is off is written down
// once and both the `disabled` of each button and the stop read it.
type ToolbarButton = "close" | "selectAll" | "pin" | "move" | "delete";
const TOOLBAR_ORDER: ToolbarButton[] = [
	"close",
	"selectAll",
	"pin",
	"move",
	"delete",
];
const switchedOff = $derived<Record<ToolbarButton, boolean>>({
	close: busy,
	selectAll: busy || !canSelectAll,
	pin: busy || count === 0,
	move: busy || count === 0,
	delete: busy || count === 0,
});
const reachable = $derived(
	TOOLBAR_ORDER.filter(
		(button) => (button !== "move" || canMove) && !switchedOff[button],
	),
);
let lastFocused = $state<ToolbarButton | null>(null);
// The first button that is on while none has had the focus, or when the one
// that had it is off or gone (Move goes with the last project).
const tabStop = $derived(
	lastFocused !== null && reachable.includes(lastFocused)
		? lastFocused
		: (reachable[0] ?? null),
);

function tabIndexOf(button: ToolbarButton): 0 | -1 {
	return tabStop === button ? 0 : -1;
}

// The menu can be open only while the button is there and no bulk action runs.
$effect(() => {
	if (!canMove || busy) moveOpen = false;
});

function chooseProject(projectId: string | null) {
	moveButtonRef?.focus({ preventScroll: true });
	moveOpen = false;
	onMove?.({ projectId });
}

// Left and Right move to the next button that is on, wrapping at the ends; Home
// and End go to the first and the last. The buttons are read from the page: what
// a person can reach is whatever is enabled right now. Not a handler on the
// toolbar itself, which a `role="toolbar"` div is not allowed to carry.
function moveBetweenButtons(event: KeyboardEvent) {
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
	const target = event.target;
	if (!(target instanceof HTMLElement) || !toolbarRef?.contains(target)) return;
	const buttons = Array.from(
		toolbarRef.querySelectorAll<HTMLElement>("button:not(:disabled)"),
	);
	const current = buttons.indexOf(target);
	if (current === -1) return;
	let next: number;
	if (event.key === "ArrowRight") next = (current + 1) % buttons.length;
	else if (event.key === "ArrowLeft")
		next = (current - 1 + buttons.length) % buttons.length;
	else if (event.key === "Home") next = 0;
	else if (event.key === "End") next = buttons.length - 1;
	else return;
	// Home and End would scroll the list behind the bar.
	event.preventDefault();
	buttons[next].focus();
}

/**
 * Whether the keyboard has the focus, on one of the bar's own buttons: the
 * button has it and the browser shows it as keyboard focus (`:focus-visible`;
 * a mouse press leaves a button focused too, and in Safari does not focus it).
 * The list asks when a person acts on the bar, before it is taken away or its
 * buttons are switched off for a bulk call: either one drops the focus it holds
 * to <body>, and for a person on the keyboard the list puts it back on a row
 * once the selection is over. For a mouse it does not: that scrolls the list.
 */
export function holdsKeyboardFocus(): boolean {
	const focused = document.activeElement;
	return (
		!!toolbarRef &&
		focused !== null &&
		toolbarRef.contains(focused) &&
		isKeyboardFocused(focused)
	);
}
</script>

<svelte:window onkeydowncapture={moveBetweenButtons} />

<div
	bind:this={toolbarRef}
	data-testid="sidebar-selection-bar"
	role="toolbar"
	aria-label={$t('sidebar.selectionToolbar')}
	class="sticky -bottom-sm -mb-sm mt-auto flex items-center gap-px border-t border-border bg-surface-overlay py-1"
>
	<button
		type="button"
		data-testid="selection-close"
		class={buttonClass}
		title={$t('sidebar.selectionClose')}
		aria-label={$t('sidebar.selectionClose')}
		tabindex={tabIndexOf('close')}
		disabled={switchedOff.close}
		onfocus={() => (lastFocused = 'close')}
		onclick={() => onClose?.()}
	>
		<X size={16} strokeWidth={2} aria-hidden="true" />
	</button>

	<!-- Only seen here: the list announces the count from a live region of its
	     own, which is in the page before a selection starts. -->
	<span
		data-testid="selection-count"
		class="min-w-0 flex-1 truncate font-sans text-[12px] text-text-primary"
	>{$t('sidebar.selectionCount', { count })}</span>

	<button
		type="button"
		data-testid="selection-select-all"
		class={buttonClass}
		title={$t('sidebar.selectAll')}
		aria-label={$t('sidebar.selectAll')}
		tabindex={tabIndexOf('selectAll')}
		disabled={switchedOff.selectAll}
		onfocus={() => (lastFocused = 'selectAll')}
		onclick={() => onSelectAll?.()}
	>
		<ListChecks size={16} strokeWidth={2} aria-hidden="true" />
	</button>

	<button
		type="button"
		data-testid="selection-pin"
		class={buttonClass}
		title={pinLabel}
		aria-label={pinLabel}
		tabindex={tabIndexOf('pin')}
		disabled={switchedOff.pin}
		onfocus={() => (lastFocused = 'pin')}
		onclick={() => onPin?.()}
	>
		{#if pinAction === 'unpin'}
			<PinOff size={16} strokeWidth={2} aria-hidden="true" />
		{:else}
			<Pin size={16} strokeWidth={2} aria-hidden="true" />
		{/if}
	</button>

	{#if canMove}
		<button
			bind:this={moveButtonRef}
			type="button"
			data-testid="selection-move"
			class="{buttonClass} aria-expanded:bg-surface-page aria-expanded:text-icon-primary"
			title={$t('sidebar.moveToProject')}
			aria-label={$t('sidebar.moveToProject')}
			aria-haspopup="menu"
			aria-expanded={moveOpen}
			tabindex={tabIndexOf('move')}
			disabled={switchedOff.move}
			onfocus={() => (lastFocused = 'move')}
			onclick={() => (moveOpen = !moveOpen)}
		>
			<FolderInput size={16} strokeWidth={2} aria-hidden="true" />
		</button>
	{/if}

	<button
		type="button"
		data-testid="selection-delete"
		class={buttonClass}
		title={$t('sidebar.delete')}
		aria-label={$t('sidebar.delete')}
		tabindex={tabIndexOf('delete')}
		disabled={switchedOff.delete}
		onfocus={() => (lastFocused = 'delete')}
		onclick={() => onDelete?.()}
	>
		<Trash2 size={16} strokeWidth={2} aria-hidden="true" />
	</button>
</div>

<Menu open={moveOpen} trigger={moveButtonRef} side="above" align="end"
	label={$t("sidebar.moveToProject")} onClose={() => (moveOpen = false)}>
		{#each projects as project (project.id)}
			<button
				type="button"
				role="menuitem"
				data-testid="selection-move-option"
				data-project-id={project.id}
				class="menu-item"
				onclick={() => chooseProject(project.id)}
			>
				<span class="menu-icon">
					<Folder size={15} strokeWidth={2} aria-hidden="true" />
				</span>
				<span class="menu-text" title={project.name}>{project.name}</span>
			</button>
		{/each}
		{#if canRemoveFromProject}
			{#if projects.length > 0}
				<div class="menu-sep" role="separator"></div>
			{/if}
			<button
				type="button"
				role="menuitem"
				data-testid="selection-remove-from-project"
				class="menu-item"
				onclick={() => chooseProject(null)}
			>
				<span class="menu-icon">
					<X size={15} strokeWidth={2} aria-hidden="true" />
				</span>
				<span class="menu-text">{$t('sidebar.removeFromProject')}</span>
			</button>
		{/if}
	</Menu>
