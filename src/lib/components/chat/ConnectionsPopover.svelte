<script lang="ts">
// Connections redesign — the composer's plug, opened.
//
// The plug was one switch: every connection or none. Leaving a single account
// out of one conversation meant disconnecting it, which affected every other
// conversation too. This opens the same list of accounts the settings tab
// shows, so the choice can be per-message without being permanent.
//
// It also finally says what state the accounts are in: how many are ready,
// and which one needs attention, with a way through to fix it.
import { AlertTriangle } from "@lucide/svelte";
import { onMount } from "svelte";
import { fade, fly } from "svelte/transition";
import type { ActiveCapabilitiesConnection } from "$lib/client/api/connections";
import {
	plexAccountLabel,
	providerDisplayName,
} from "$lib/client/connections/provider-catalog";
import {
	isAccountOn,
	isReady,
	needsAttention,
	readyCount,
} from "$lib/client/connections/composer-selection";
import BrandIcon from "$lib/components/ui/BrandIcon.svelte";
import { hasOpenDialog } from "$lib/components/ui/DialogShell.svelte";
import Toggle from "$lib/components/ui/Toggle.svelte";
import { t } from "$lib/i18n";
import { portalToBody } from "$lib/utils/portal";
import { reducedMotionAware } from "$lib/utils/motion";
import {
	isPhoneViewport,
	watchPhoneViewport,
} from "$lib/utils/viewport.svelte";
import { followAnchor } from "./anchored-popup";

let {
	triggerElement,
	connections,
	flippedIds,
	// Owned by the composer, not derived here: with no per-account list from
	// the server this is the old all-or-nothing switch's state, and the
	// popover must show that rather than computing "nothing is on" from an
	// empty list.
	masterOn,
	onToggleMaster,
	onToggleAccount,
	onManage,
	onClose,
}: {
	triggerElement?: HTMLButtonElement;
	connections: ActiveCapabilitiesConnection[];
	// The accounts flipped away from their own "Use it without asking"
	// setting for this conversation — see composer-selection's isAccountOn.
	flippedIds: ReadonlySet<string>;
	masterOn: boolean;
	onToggleMaster: () => void;
	onToggleAccount: (id: string) => void;
	onManage: () => void;
	onClose: () => void;
} = $props();

let root = $state<HTMLDivElement | undefined>(undefined);

// Applied as `transition:` rather than a CSS `animation`, so the popover
// plays on the way OUT as well as in — the composer's command tray next to it
// already animates both ways, and a menu that appears softly and then
// vanishes on a frame reads as a glitch. Wrapped in reducedMotionAware
// because Svelte's css transitions interpolate styles directly and the
// app-wide reduced-motion override cannot reach them.
const popoverFly = reducedMotionAware(fly);
const scrimFade = reducedMotionAware(fade);

const MAX_POPOVER_HEIGHT = 416;
let isSheet = $state(isPhoneViewport());
const anchored = $derived(!isSheet && Boolean(triggerElement));
let placement = $state<string>();

$effect(() => {
	if (!root || !anchored) return;
	return followAnchor({
		anchor: () => triggerElement,
		popup: root,
		maxHeight: MAX_POPOVER_HEIGHT,
		onPlace: (style) => (placement = style),
	});
});

const counts = $derived(readyCount(connections, flippedIds));
const master = $derived(masterOn);
const attention = $derived(needsAttention(connections));
const ready = $derived(connections.filter(isReady));

function capabilityList(conn: ActiveCapabilitiesConnection): string {
	return conn.capabilities
		.map((capability) =>
			$t(`connections.capability.${capability}` as Parameters<typeof $t>[0]),
		)
		.join(", ");
}

function closeWithFocus() {
	onClose();
	triggerElement?.focus({ preventScroll: true });
}

let initialFocusApplied = false;
$effect(() => {
	if (!root || (anchored && !placement) || initialFocusApplied) return;
	const panel = root;
	// Focus after placement has made the portalled panel visible.
	const frame = requestAnimationFrame(() => {
		initialFocusApplied = true;
		panel
			.querySelector<HTMLButtonElement>(
				".master-row button:not(:disabled), .attention-manage",
			)
			?.focus({ preventScroll: true });
	});
	return () => cancelAnimationFrame(frame);
});

onMount(() => {
	const stopWatchingViewport = watchPhoneViewport((phone) => (isSheet = phone));
	const handlePointerDown = (event: MouseEvent | TouchEvent) => {
		const target = event.target as Node;
		if (root && !root.contains(target) && !triggerElement?.contains(target))
			onClose();
	};
	const handleKeyDown = (event: KeyboardEvent) => {
		if (event.key === "Escape" && !event.defaultPrevented && !hasOpenDialog()) {
			event.preventDefault();
			closeWithFocus();
		}
	};
	document.addEventListener("mousedown", handlePointerDown);
	document.addEventListener("touchstart", handlePointerDown, { passive: true });
	window.addEventListener("keydown", handleKeyDown);
	return () => {
		stopWatchingViewport();
		document.removeEventListener("mousedown", handlePointerDown);
		document.removeEventListener("touchstart", handlePointerDown);
		window.removeEventListener("keydown", handleKeyDown);
	};
});
</script>

{#if isSheet}
	<div
		class="connections-scrim"
		use:portalToBody
		transition:scrimFade={{ duration: 140 }}
		aria-hidden="true"
	></div>
{/if}
<div
	bind:this={root}
	class="connections-popover"
	class:connections-popover--sheet={isSheet}
	class:connections-popover--anchored={anchored}
	class:connections-popover--wide={ready.length >= 4}
	style={anchored ? placement ?? 'visibility: hidden' : undefined}
	use:portalToBody={isSheet || anchored}
	transition:popoverFly={{ duration: isSheet ? 200 : 140, y: isSheet ? 24 : 4 }}
	data-testid="connections-popover"
	role="group"
	aria-label={$t('connections.chat.useMyConnections')}
>
	<div class="connections-header">
		{#if isSheet}
			<!-- Dismissal #1 of three, and the same grabber every other sheet in
			     the system draws. It was a decorative div: the one affordance a
			     sheet advertises as "drag or tap me to put this away" did nothing
			     at all here, and a screen reader was told to ignore the only
			     labelled way out. -->
			<button
				type="button"
				class="sheet-grip"
				data-testid="connections-popover-grabber"
				aria-label={$t('composerSheet.close')}
				onclick={closeWithFocus}
			><span></span></button>
		{/if}
		<div class="master-row">
			<div class="master-text">
				<p class="master-label">{$t('connections.chat.useMyConnections')}</p>
				{#if connections.length > 0}
					<p class="master-sub">
						{$t('connections.chat.accountsEnabled', {
							enabled: counts.on,
							total: counts.total,
						})}
					</p>
				{/if}
			</div>
			<!-- Locked only when the account list is present AND nothing in it can
			     serve anything. An empty list means the server didn't send one, and
			     the master switch is then the all-or-nothing control it always was —
			     locking it there would take away the only choice the user has. -->
			<Toggle
				checked={master}
				disabled={connections.length > 0 && ready.length === 0}
				ariaLabel={$t('connections.chat.useMyConnections')}
				onChange={() => onToggleMaster()}
			/>
		</div>

	</div>

	{#if ready.length > 0}
		<div class="account-list">
			{#each ready as conn (conn.id)}
				{@const name = providerDisplayName(conn.provider, $t)}
				{@const account = conn.provider === 'plex' ? plexAccountLabel(conn, name) : conn.accountIdentifier?.trim() || (conn.label !== name ? conn.label : null)}
				{@const caps = capabilityList(conn)}
				<div class="account-row" data-testid={`connections-popover-account-${conn.id}`}>
					<span class="account-mark">
						<BrandIcon provider={conn.provider} size={13} ariaHidden />
					</span>
					<span class="account-text" title={[name, account, caps].filter(Boolean).join(" · ")}>
						<span class="account-name">{name}</span>
						<span class="account-caps">{account ? `${account} · ${caps}` : caps}</span>
					</span>
					<Toggle
						checked={isAccountOn(conn, flippedIds)}
						ariaLabel={account ? `${name} · ${account}` : name}
						onChange={() => onToggleAccount(conn.id)}
					/>
				</div>
			{/each}
		</div>
	{/if}

	<div class="attention-row">
		{#if attention.length > 0}
			<span class="attention-icon" aria-hidden="true">
				<AlertTriangle size={12} strokeWidth={2} />
			</span>
		{/if}
		<span class="attention-text">
			{attention.length > 0
				? $t('connections.chat.needsAttention', {
					provider: providerDisplayName(attention[0].provider, $t),
				})
				: connections.length === 0
					? $t('connections.chat.noAccounts')
					: $t('connections.title')}
		</span>
		<button type="button" class="attention-manage" onclick={onManage}>
			{$t('connections.actions.manage')}
		</button>
	</div>
</div>

<style>
	.connections-popover {
		position: absolute;
		left: 0;
		bottom: calc(100% + 8px);
		z-index: 40;
		width: min(19rem, calc(100vw - 2rem));
		max-height: 26rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		scroll-padding-block: 4.5rem 3.5rem;
		border: 1px solid var(--menu-border);
		border-radius: 0.72rem;
		background: var(--menu-surface);
		box-shadow: var(--menu-shadow);
		backdrop-filter: blur(14px);
	}

	.connections-popover--anchored {
		position: fixed;
		bottom: auto;
		z-index: var(--z-menu);
	}

	.connections-popover--wide {
		width: min(30rem, calc(100vw - 2rem));
	}

	.connections-header,
	.attention-row {
		position: sticky;
		z-index: 1;
		background: var(--menu-surface);
	}

	.connections-header {
		top: 0;
	}

	/* Phone: a bottom sheet over the page. `position: fixed` alone is not
	   enough — the landing page centres its composer with
	   `translateY(-50%)`, which makes that composer the containing block and
	   left this sheet floating in the middle of the screen. `portalToBody`
	   moves it out to the body, where fixed means the viewport. */
	.connections-scrim {
		position: fixed;
		inset: 0;
		z-index: calc(var(--z-menu) - 1);
		background: var(--scrim);
	}

	.connections-popover--sheet {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		width: auto;
		z-index: var(--z-menu);
		max-height: min(76dvh, 34rem);
		scroll-padding-block-start: 7rem;
		border-radius: 1rem 1rem 0 0;
		border-bottom: 0;
		box-shadow: 0 -12px 32px rgba(0, 0, 0, 0.18);
	}

	/* 44px drag strip holding the 36×4 bar. */
	.sheet-grip {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 100%;
		height: 44px;
		border: 0;
		padding: 0;
		background: inherit;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.sheet-grip span {
		width: 36px;
		height: 4px;
		border-radius: 2px;
		background: var(--border-default);
		transition: background-color var(--duration-standard) var(--ease-out);
	}

	.sheet-grip:hover span,
	.sheet-grip:focus-visible span {
		background: var(--text-muted);
	}

	.sheet-grip:focus-visible {
		outline: none;
		box-shadow: inset 0 0 0 2px var(--focus-ring);
	}

	@media (prefers-reduced-motion: reduce) {
		.sheet-grip span {
			transition: none;
		}
	}

	.connections-popover--sheet .account-row,
	.connections-popover--sheet .master-row {
		min-height: 44px;
	}


	.connections-popover--sheet .attention-manage {
		min-height: 44px;
	}

	.master-row {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.75rem 0.875rem 0.625rem;
		border-bottom: 1px solid var(--border-subtle);
	}

	.master-text {
		flex: 1 1 auto;
		min-width: 0;
	}

	.master-label {
		margin: 0;
		font-size: 0.8125rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.master-sub {
		margin: 0.125rem 0 0 0;
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.account-list {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.3125rem;
		padding: 0.4375rem;
	}

	.connections-popover--wide:not(.connections-popover--sheet) .account-list {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.account-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.4375rem 0.5rem;
		min-width: 0;
		min-height: 2.75rem;
		border-radius: var(--radius-md);
		background: var(--surface-page);
	}

	.account-mark {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 1.5rem;
		height: 1.5rem;
		flex-shrink: 0;
		border-radius: var(--radius-sm);
		border: 1px solid var(--border-default);
		background: var(--surface-page);
		color: var(--text-secondary);
	}

	.account-text {
		flex: 1 1 auto;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.account-name,
	.account-caps {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.account-name {
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--text-primary);
	}

	.account-caps {
		font-size: 0.75rem;
		color: var(--text-muted);
	}

	.attention-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		bottom: 0;
		padding: 0.5rem 0.875rem;
		border-top: 1px solid var(--border-subtle);
	}

	.connections-popover--sheet .attention-row {
		padding-bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px));
	}

	.attention-icon {
		display: inline-flex;
		flex-shrink: 0;
		color: var(--warning);
	}

	.attention-text {
		flex: 1 1 auto;
		min-width: 0;
		font-size: 0.75rem;
		color: var(--text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.attention-manage {
		flex-shrink: 0;
		padding: 0.1875rem 0.5rem;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
		background: var(--surface-page);
		font-size: 0.6875rem;
		color: var(--text-secondary);
		cursor: pointer;
		transition:
			border-color var(--duration-standard),
			color var(--duration-standard);
	}

	.attention-manage:hover {
		border-color: var(--accent);
		color: var(--accent);
	}

	.attention-manage:focus-visible {
		outline: none;
		box-shadow: 0 0 0 2px var(--focus-ring);
	}
</style>
