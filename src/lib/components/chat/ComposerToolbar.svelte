<script lang="ts">
import {
	ChevronDown,
	Cpu,
	Paperclip,
	Plug,
	Plus,
	VenetianMask,
} from "@lucide/svelte";
import type { Snippet } from "svelte";
import { spotlightTarget } from "$lib/actions/spotlight";
import ModelIcon from "$lib/components/ui/ModelIcon.svelte";
import { t } from "$lib/i18n";
import { uiLanguage } from "$lib/stores/settings";

let {
	disabled,
	editing,
	toolsOpen,
	onTools,
	attachDisabled,
	attachOn,
	attachLabel,
	onAttach,
	modelName,
	modelIcon,
	modelOpen,
	onModel,
	hasConnections,
	accountsOn,
	connectionCount,
	connectionsLabel,
	connectionsOpen,
	onConnections,
	incognitoToggleDisabled = false,
	onToggleIncognito,
	incognitoOn,
	incognitoOpen,
	onIncognito,
	longPressLabel,
	onLongPress,
	onRelease,
	onContextMenu,
	docked = false,
	toolsMenuTrigger = $bindable(null),
	connectionsTrigger = $bindable(),
	incognitoFaceTrigger = $bindable(),
	tools,
	connections,
	incognito,
	ring,
}: {
	docked?: boolean;
	disabled: boolean;
	editing: boolean;
	toolsOpen: boolean;
	onTools: () => void;
	attachDisabled: boolean;
	attachOn: boolean;
	attachLabel: string;
	onAttach: () => void;
	modelName: string | null;
	modelIcon: string | null;
	modelOpen: boolean;
	onModel: () => void;
	hasConnections: boolean;
	accountsOn: boolean;
	connectionCount: number | null;
	connectionsLabel: string;
	connectionsOpen: boolean;
	onConnections: () => void;
	incognitoToggleDisabled?: boolean;
	onToggleIncognito?: () => void;
	incognitoOn: boolean;
	incognitoOpen: boolean;
	onIncognito: () => void;
	longPressLabel: string | null;
	onLongPress: (label: string) => void;
	onRelease: () => void;
	onContextMenu: (event: Event) => void;
	toolsMenuTrigger: HTMLButtonElement | null;
	connectionsTrigger: HTMLButtonElement | undefined;
	incognitoFaceTrigger: HTMLButtonElement | undefined;
	tools: Snippet;
	connections: Snippet;
	incognito: Snippet;
	ring: Snippet;
} = $props();
</script>

<div class="composer-toolbar" class:composer-toolbar-docked={docked} class:is-editing={editing} data-testid="composer-toolbar">
	<button
		type="button"
		bind:this={toolsMenuTrigger}
		data-testid="composer-tools-trigger"
		class="chip icon-chip"
		class:is-open={toolsOpen}
		onclick={onTools}
		{disabled}
		aria-label={$t('chat.openComposerTools')}
		aria-haspopup="menu"
		aria-expanded={toolsOpen}
	>
		<Plus size={18} strokeWidth={2.2} aria-hidden="true" />
	</button>
	<!-- A portalled menu can move the last node of its Svelte block. Keep
	     each block's teardown range inside a host that owns no toolbar faces. -->
	<div class="contents">{@render tools()}</div>

	<button
		type="button"
		data-testid="attach-toggle"
		class="chip attach-chip"
		use:spotlightTarget={"composer.attach"}
		onclick={onAttach}
		disabled={disabled || attachDisabled}
		aria-pressed={attachOn}
		aria-label={attachLabel}
		title={attachLabel}
		onpointerdown={() => onLongPress(attachLabel)}
		onpointerup={onRelease}
		onpointerleave={onRelease}
		onpointercancel={onRelease}
		oncontextmenu={onContextMenu}
	>
		<Paperclip size={16} aria-hidden="true" />
		<span class="chip-label">{$t('chat.attachPill')}</span>
	</button>

	<button
		type="button"
		class="chip model-chip"
		data-testid="model-chip"
		aria-haspopup="dialog"
		aria-expanded={modelOpen}
		aria-label={modelName ? $t('modelSelector.currentModel', { model: modelName }) : $t('modelSelector.guideTitle')}
		title={modelName ?? undefined}
		{disabled}
		onclick={onModel}
	>
		{#if modelName}
			<ModelIcon iconUrl={modelIcon} displayName={modelName} size={16} />
		{:else}
			<Cpu size={16} aria-hidden="true" />
		{/if}
		<span class="chip-label">{modelName ?? $t('modelSelector.selectModel')}</span>
		<ChevronDown size={14} aria-hidden="true" />
	</button>

	<button
		type="button"
		bind:this={connectionsTrigger}
		data-testid="connections-toggle"
		class="chip connections-chip"
		onclick={onConnections}
		{disabled}
		aria-disabled={!hasConnections}
		aria-pressed={accountsOn}
		aria-expanded={hasConnections ? connectionsOpen : undefined}
		aria-label={connectionsLabel}
		title={connectionsLabel}
		onpointerdown={() => onLongPress(connectionsLabel)}
		onpointerup={onRelease}
		onpointerleave={onRelease}
		onpointercancel={onRelease}
		oncontextmenu={onContextMenu}
	>
		<Plug size={16} aria-hidden="true" />
		<span class="chip-label">{$t('chat.connectionsPill')}</span>
		{#if connectionCount !== null}
			<span class="count-badge" aria-hidden="true">{connectionCount.toLocaleString($uiLanguage)}</span>
		{/if}
	</button>
	<div class="contents">{@render connections()}</div>

	{#if onToggleIncognito || incognitoOn}
		<button
			type="button"
			bind:this={incognitoFaceTrigger}
			data-testid={onToggleIncognito ? "incognito-arm" : "incognito-face"}
			use:spotlightTarget={onToggleIncognito ? "home.incognito" : undefined}
			class="chip incognito-chip"
			onclick={onToggleIncognito ?? onIncognito}
			disabled={Boolean(onToggleIncognito && (disabled || incognitoToggleDisabled))}
			aria-pressed={incognitoOn}
			aria-label={$t(onToggleIncognito ? 'chat.incognitoChip' : 'chat.incognitoOn')}
			title={$t(onToggleIncognito ? 'chat.incognitoChip' : 'chat.incognitoOn')}
			aria-haspopup={onToggleIncognito ? undefined : "dialog"}
			aria-expanded={onToggleIncognito ? undefined : incognitoOpen}
			aria-controls={incognitoOpen ? 'incognito-popover' : undefined}
			onpointerdown={() => onLongPress($t(onToggleIncognito ? 'chat.incognitoChip' : 'chat.incognitoOn'))}
			onpointerup={onRelease}
			onpointerleave={onRelease}
			onpointercancel={onRelease}
			oncontextmenu={onContextMenu}
		>
			<VenetianMask size={16} aria-hidden="true" />
			<span class="chip-label">{$t('chat.incognitoChip')}</span>
		</button>
		<div class="contents">{@render incognito()}</div>
	{/if}

	<div class="toolbar-end">{@render ring()}</div>

	{#if longPressLabel}
		<span class="longpress-label" role="status">{longPressLabel}</span>
	{/if}
</div>

<style>
	.composer-toolbar {
		position: relative;
		container: composer-toolbar / inline-size;
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
		padding-top: 6px;
	}

	.composer-toolbar-docked {
		position: absolute;
		left: 4px;
		bottom: 4px;
		width: auto;
		padding: 0;
		z-index: 1;
	}

	@media (max-width: 767.98px) {
		.composer-toolbar-docked > .icon-chip {
			min-width: 44px;
			min-height: 44px;
		}
	}

	.composer-toolbar.is-editing { display: none; }

	.chip {
		flex: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
		user-select: none;
	}

	.icon-chip, .chip:has(.chip-label) {
		justify-content: center;
	}

	.icon-chip {
		min-width: 32px;
		padding-inline: 7px;
	}

	.icon-chip.is-open {
		--chip-fill: var(--accent-tint);
		color: var(--accent-text);
	}

	.chip[aria-disabled='true'] {
		opacity: 0.5;
		cursor: default;
	}

	.model-chip {
		flex: 0 1 auto;
		max-width: 12rem;
	}

	.toolbar-end {
		flex: none;
		margin-inline-start: auto;
	}

	.longpress-label {
		position: absolute;
		bottom: calc(100% + 6px);
		inset-inline-start: 0;
		z-index: var(--z-menu);
		max-width: 100%;
		padding: 0.3rem 0.5rem;
		border-radius: var(--radius-control);
		background: var(--text-primary);
		color: var(--surface-page);
		font-size: var(--text-xs);
		pointer-events: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	@media (pointer: coarse) {
		.chip {
			min-width: 44px;
		}
	}

	@container composer-toolbar (max-width: 28rem) {
		.connections-chip > .chip-label { display: none; }
	}

	@container composer-toolbar (max-width: 24rem) {
		.incognito-chip > .chip-label { display: none; }
	}

	@container composer-toolbar (max-width: 22rem) {
		.attach-chip > .chip-label { display: none; }
	}

	@container composer-toolbar (max-width: 20rem) {
		.model-chip > .chip-label { display: none; }
		.chip {
			gap: 4px;
			padding-inline: 4px;
		}
	}
</style>
