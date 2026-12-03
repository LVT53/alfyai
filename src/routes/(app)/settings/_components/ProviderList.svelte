<script lang="ts">
import Menu from "$lib/components/ui/Menu.svelte";
import Toggle from "$lib/components/ui/Toggle.svelte";
// The provider list, rebuilt to the board: one row per provider with three
// controls instead of nine — models, on/off, and a menu holding Discover,
// Manage, Edit, Test and Delete — and the models themselves in a drawer on the
// row rather than a raw `fixed inset-0` overlay.
import {
	AlertTriangle,
	Bolt,
	ChevronDown,
	ChevronUp,
	MoreVertical,
	Pencil,
	Plus,
	RefreshCw,
	Search,
	SlidersHorizontal,
	TestTube,
	Trash2,
} from "@lucide/svelte";
import { slide } from "svelte/transition";
import type { Provider, ProviderModel } from "$lib/client/api/admin";
import { t } from "$lib/i18n";
import {
	regionCodeToFlag,
	regionDisplayName,
} from "$lib/services/processing-region";
import { reducedMotionAware } from "$lib/utils/motion";
import { providerHasFallbackWarning } from "./model-fallback";
import "./system/system.css";

const drawerSlide = reducedMotionAware(slide);

let {
	providers = [],
	providerModels = [],
	loading = false,
	error = "",
	message = "",
	openProviderId = $bindable(""),
	busyProviderId = "",
	onAdd,
	onEdit,
	onDelete,
	onToggleEnabled,
	onDiscover,
	onManageModels,
	onReorder,
	onTest,
	drawer,
}: {
	providers: Provider[];
	providerModels?: ProviderModel[];
	loading?: boolean;
	error?: string;
	message?: string;
	/** Provider whose model drawer is open. */
	openProviderId?: string;
	/** Provider currently being deleted — its row's controls go inert. */
	busyProviderId?: string;
	onAdd: () => void;
	onEdit: (provider: Provider) => void;
	onDelete: (provider: Provider) => void;
	onToggleEnabled: (
		provider: Provider,
		enabled: boolean,
	) => void | Promise<void>;
	onDiscover: (provider: Provider) => void | Promise<void>;
	onManageModels?: (providerId: string) => void;
	onReorder?: (
		providerId: string,
		direction: "up" | "down",
	) => void | Promise<void>;
	onTest?: (provider: Provider) => void | Promise<void>;
	/** Rendered inside the open provider's drawer. */
	drawer?: import("svelte").Snippet<[string]>;
} = $props();

let togglingId = $state<string | null>(null);
let discoveringId = $state<string | null>(null);
let movingId = $state<string | null>(null);
let menuProviderId = $state<string | null>(null);
let menuTrigger = $state<HTMLButtonElement>();
let enabledOnly = $state(false);

const shown = $derived(
	enabledOnly ? providers.filter((provider) => provider.enabled) : providers,
);

function truncateUrl(url: string, max = 48): string {
	return url.length > max ? `${url.slice(0, max)}…` : url;
}

function initials(provider: Provider): string {
	return provider.displayName.slice(0, 2).toUpperCase();
}

function modelCount(providerId: string): number {
	return providerModels.filter((model) => model.providerId === providerId)
		.length;
}

async function handleMove(provider: Provider, direction: "up" | "down") {
	movingId = provider.id;
	try {
		await onReorder?.(provider.id, direction);
	} finally {
		movingId = null;
	}
}

async function handleToggle(provider: Provider) {
	togglingId = provider.id;
	try {
		await onToggleEnabled(provider, !provider.enabled);
	} finally {
		togglingId = null;
	}
}

async function handleDiscover(provider: Provider) {
	menuProviderId = null;
	discoveringId = provider.id;
	try {
		await onDiscover(provider);
	} finally {
		discoveringId = null;
	}
}

function toggleDrawer(provider: Provider) {
	openProviderId = openProviderId === provider.id ? "" : provider.id;
	if (openProviderId) onManageModels?.(provider.id);
}

function closeMenu() {
	menuProviderId = null;
}
</script>

<div class="sys-stack" data-testid="provider-list">
	<div class="sys-card-head" style="margin-bottom: 0">
		<span class="sys-grow">
			<h3 class="card-title">{$t('admin.system.providers.title')}</h3>
			<p class="card-desc">{$t('admin.system.providers.description')}</p>
		</span>
		<span class="sys-card-actions">
			<button
				type="button"
				class="chip chip--sm"
				aria-pressed={enabledOnly}
				onclick={() => (enabledOnly = !enabledOnly)}
			>
				<SlidersHorizontal size={12} strokeWidth={2} aria-hidden="true" />
				{$t('admin.system.providers.enabledOnly')}
			</button>
			<button type="button" class="btn-primary btn-sm" onclick={onAdd}>
				<Plus size={13} strokeWidth={2} aria-hidden="true" />
				{$t('admin.system.providers.add')}
			</button>
		</span>
	</div>

	{#if loading}
		<p class="sys-sm sys-muted">{$t('common.loading')}</p>
	{:else if error}
		<p class="sys-error" role="alert">{error}</p>
	{:else if providers.length === 0}
		<div class="empty empty--compact" data-kit>
			<p style="margin: 0 0 10px">{$t('admin.noProvidersYet')}</p>
			<button type="button" class="btn-secondary btn-sm" onclick={onAdd}>
				{$t('admin.system.providers.add')}
			</button>
		</div>
	{:else if shown.length === 0}
		<div class="empty empty--compact" data-kit>{$t('admin.system.providers.emptyFiltered')}</div>
	{:else}
		<div class="sys-list">
			{#each shown as provider, index (provider.id)}
				{@const count = modelCount(provider.id)}
				{@const open = openProviderId === provider.id}
				<div>
					<div
						class="list-row list-row--settings sys-list-row flex-wrap"
						class:sys-row-busy={busyProviderId === provider.id}
						style={open ? 'border-radius: var(--radius-md) var(--radius-md) 0 0' : ''}
						data-testid={`provider-row-${provider.id}`}
						aria-busy={busyProviderId === provider.id}
					>
						<span
							class="sys-dot"
							class:sys-dot-on={provider.enabled}
							class:sys-dot-off={!provider.enabled}
						></span>
						<span class="sys-avatar" aria-hidden="true">
							{#if provider.iconAssetId}
								<img
									src={`/api/campaign-assets/${encodeURIComponent(provider.iconAssetId)}/content`}
									alt=""
								/>
							{:else}
								{initials(provider)}
							{/if}
						</span>

						<span class="sys-grow" style="min-width: 0">
							<span class="sys-label">
								<span class="sys-truncate">{provider.displayName}</span>
								{#if provider.processingRegionCode}
									<span
										class="chip chip--sm"
										title={$t('modelSelector.processingRegion', {
											region: regionDisplayName(provider.processingRegionCode),
										})}
									>
										{regionCodeToFlag(provider.processingRegionCode)}
										{provider.processingRegionCode.toUpperCase()}
									</span>
								{/if}
								{#if providerHasFallbackWarning(provider.id, providerModels)}
									<span
										class="sys-nowrap"
										style="color: var(--danger); display: inline-flex"
										title={$t('admin.modelFallbackProviderWarning')}
										aria-label={$t('admin.modelFallbackProviderWarning')}
										role="img"
									>
										<AlertTriangle size={14} strokeWidth={2} aria-hidden="true" />
									</span>
								{/if}
							</span>
							<span class="setting-key">
								{provider.name} · {truncateUrl(provider.baseUrl)}
							</span>
						</span>

						<button
							type="button"
							class="btn-secondary btn-sm"
							aria-expanded={open}
							aria-label={$t('admin.system.providers.expandA11y', {
								provider: provider.displayName,
							})}
							data-testid={`provider-models-${provider.id}`}
							onclick={() => toggleDrawer(provider)}
						>
							{count === 1
								? $t('admin.system.providers.modelCountOne')
								: $t('admin.system.providers.modelCount', { count: String(count) })}
							{#if open}
								<ChevronUp size={12} strokeWidth={2} aria-hidden="true" />
							{:else}
								<ChevronDown size={12} strokeWidth={2} aria-hidden="true" />
							{/if}
						</button>

						<Toggle
							checked={provider.enabled}
							ariaLabel={$t('admin.system.providers.toggleA11y', {
								provider: provider.displayName,
							})}
							disabled={togglingId === provider.id || busyProviderId === provider.id}
							data-testid={`provider-toggle-${provider.id}`}
							onChange={() => handleToggle(provider)}
						/>
						<span
							class="chip chip--sm text-success"
							title={$t('admin.system.appliesImmediately')}
							aria-label={$t('admin.system.appliesImmediately')}
							role="img"
						>
							<Bolt size={10} strokeWidth={2.5} aria-hidden="true" />
						</span>

						{#if onReorder}
							<button
								type="button"
								class="btn-secondary btn-sm"
								disabled={movingId === provider.id || index === 0}
								aria-label={$t('admin.system.providers.moveUp', {
									provider: provider.displayName,
								})}
								onclick={() => handleMove(provider, 'up')}
							>
								<ChevronUp size={13} strokeWidth={2} aria-hidden="true" />
							</button>
							<button
								type="button"
								class="btn-secondary btn-sm"
								disabled={movingId === provider.id || index === shown.length - 1}
								aria-label={$t('admin.system.providers.moveDown', {
									provider: provider.displayName,
								})}
								onclick={() => handleMove(provider, 'down')}
							>
								<ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
							</button>
						{/if}

						<span style="position: relative">
							<button
								type="button"
								class="btn-icon-bare"
								aria-haspopup="menu"
								aria-expanded={menuProviderId === provider.id}
								aria-label={$t('admin.system.providers.menu', {
									provider: provider.displayName,
								})}
								disabled={busyProviderId === provider.id}
								data-testid={`provider-menu-${provider.id}`}
								onclick={(event) => {
									menuTrigger = event.currentTarget;
									menuProviderId = menuProviderId === provider.id ? null : provider.id;
								}}
							>
								<MoreVertical size={14} strokeWidth={2} aria-hidden="true" />
							</button>
							{#if menuProviderId === provider.id}
								<Menu
									open
									trigger={menuTrigger}
									onClose={closeMenu}
									align="end"
									label={$t('admin.system.providers.menu', { provider: provider.displayName })}
								>
									<button
										type="button"
										role="menuitem"
										class="menu-item"
										disabled={discoveringId === provider.id}
										onclick={() => handleDiscover(provider)}
									>
										<Search size={14} strokeWidth={2} aria-hidden="true" />
										{discoveringId === provider.id
											? $t('common.loading')
											: $t('admin.system.providers.discover')}
									</button>
									<button
										type="button"
										role="menuitem"
										class="menu-item"
										onclick={() => {
											closeMenu();
											openProviderId = provider.id;
											onManageModels?.(provider.id);
										}}
									>
										<SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" />
										{$t('admin.system.providers.manage')}
									</button>
									<button
										type="button"
										role="menuitem"
										class="menu-item"
										onclick={() => {
											closeMenu();
											onEdit(provider);
										}}
									>
										<Pencil size={14} strokeWidth={2} aria-hidden="true" />
										{$t('admin.system.providers.edit')}
									</button>
									{#if onTest}
										<button
											type="button"
											role="menuitem"
											class="menu-item"
											onclick={() => {
												closeMenu();
												void onTest?.(provider);
											}}
										>
											<TestTube size={14} strokeWidth={2} aria-hidden="true" />
											{$t('admin.system.providers.test')}
										</button>
									{/if}
									<hr class="my-1 border-border-default" />
									<button
										type="button"
										role="menuitem"
										class="menu-item menu-item--danger"
										data-testid={`provider-delete-${provider.id}`}
										onclick={() => {
											closeMenu();
											onDelete(provider);
										}}
									>
										<Trash2 size={14} strokeWidth={2} aria-hidden="true" />
										{$t('admin.system.providers.delete')}
									</button>
								</Menu>
							{/if}
						</span>
					</div>

					{#if open}
						<div class="sys-list-drawer" transition:drawerSlide={{ duration: 180 }}>
							<div class="sys-list-drawer-head">
								<span class="sys-eyebrow sys-grow">
									{$t('admin.system.providers.modelsOn', {
										provider: provider.displayName,
									})}
								</span>
								<button
									type="button"
									class="btn-secondary btn-sm"
									disabled={discoveringId === provider.id}
									onclick={() => handleDiscover(provider)}
								>
									<RefreshCw size={12} strokeWidth={2} aria-hidden="true" />
									{$t('admin.system.providers.discover')}
								</button>
							</div>
							<div style="padding: 10px 12px">
								{#if drawer}
									{@render drawer(provider.id)}
								{/if}
							</div>
						</div>
					{/if}
				</div>
			{/each}
		</div>
	{/if}

	{#if message}
		<p class="sys-sm" style="color: var(--success)" role="status">{message}</p>
	{/if}
</div>
