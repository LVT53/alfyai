<script lang="ts">
import { onDestroy, onMount } from "svelte";
import { browser } from "$app/environment";
import { page } from "$app/state";
import { spotlightTarget } from "$lib/actions/spotlight";
import { appPlacePath } from "$lib/app-places";
import { logout } from "$lib/client/api/auth";
import { clearClientAccountState } from "$lib/client/session-boundary";
import { t } from "$lib/i18n";
import {
	sidebarOpen,
	sidebarCollapsed,
	sidebarFoldedForPanel,
	sidebarWidth,
	sidebarDockWidthLimit,
	resizeSidebar,
	toggleSidebarCollapsed,
	clampSidebarWidth,
	SIDEBAR_DEFAULT_WIDTH,
	currentConversationId,
} from "$lib/stores/ui";
import {
	conversations,
	markConversationAtlasBadgeSeen,
} from "$lib/stores/conversations";
import {
	pendingSpotlight,
	type SpotlightRequest,
	spotlightRequest,
} from "$lib/stores/spotlight";
import {
	initViewportTracking,
	viewportStore,
} from "$lib/utils/viewport.svelte";
import { goto, invalidateAll } from "$app/navigation";
import { navigating } from "$app/stores";
import { fade } from "svelte/transition";
import { focusTrap } from "$lib/utils/focus-trap";
import { MOTION_DURATION, reducedMotionAware } from "$lib/utils/motion";
import { startNewChat } from "$lib/client/new-chat";
import ConversationList from "../sidebar/ConversationList.svelte";
import SearchModal from "../search/SearchModal.svelte";
import AvatarCircle from "../ui/AvatarCircle.svelte";
import Menu from "../ui/Menu.svelte";
import ConfirmDialog from "../ui/ConfirmDialog.svelte";
import {
	deregisterDialog,
	isTopmostDialog,
	registerDialog,
} from "../ui/DialogShell.svelte";
import Spinner from "../ui/Spinner.svelte";
import LogoMark from "../chat/LogoMark.svelte";
import AppVersionBadge from "./AppVersionBadge.svelte";
import {
	ChevronRight,
	ChevronLeft,
	X,
	MessageSquarePlus,
	Settings,
	Search,
	BookOpen,
	CircleQuestionMark,
	LogOut,
} from "@lucide/svelte";
import type { SessionUser } from "$lib/server/services/auth-types";
import type { ConversationListItem } from "$lib/server/services/conversations";
import type { Project } from "$lib/server/services/projects";
import { avatarState } from "$lib/stores/avatar";

let {
	open = false,
	conversationsData = [],
	projectsData = [],
	user = null,
	appVersion = null,
	onAppVersionClick = undefined,
}: {
	open?: boolean;
	conversationsData?: ConversationListItem[];
	projectsData?: Project[];
	user?: SessionUser | null;
	appVersion?: { compact: string; full: string } | null;
	onAppVersionClick?: (() => void) | undefined;
} = $props();

// prefers-reduced-motion: the CSS reset in app.css cannot reach this
// JS-driven transition (see motion.ts), so wrap it explicitly.
const overlayFade = reducedMotionAware(fade);

const isDesktop = $derived(viewportStore.tier === "desktop");
let showSearchModal = $state(false);
let showLogoutConfirm = $state(false);
let accountOpen = $state(false);
let accountTrigger = $state<HTMLButtonElement>();
const sidebarId = $props.id();
const drawerId = Symbol();
let drawer = $state<HTMLElement>();
let closeDrawerButton = $state<HTMLButtonElement>();

$effect(() => {
	if (isDesktop || !open || !drawer) return;
	registerDialog(drawerId);
	const releaseFocus = focusTrap({
		focus: { target: () => closeDrawerButton },
		isTopmost: () => isTopmostDialog(drawerId),
		onEscape: (event) => {
			if (event.defaultPrevented) return;
			event.preventDefault();
			sidebarOpen.set(false);
		},
		preventScroll: true,
		restoreFocusOnCleanup: true,
	})(drawer);
	return () => {
		if (typeof releaseFocus === "function") releaseFocus();
		deregisterDialog(drawerId);
	};
});

$effect(() => {
	if (!isDesktop && !open) accountOpen = false;
});
let transitionsEnabled = $state(false);
let resize = $state<{ pointerId: number; x: number; width: number } | null>(
	null,
);

const isCollapsed = $derived(
	isDesktop && ($sidebarCollapsed || $sidebarFoldedForPanel),
);
let viewportWidth = $state(0);
const hasResizeWidth = $derived(isDesktop || viewportWidth >= 768);
const canResize = $derived(
	hasResizeWidth && (isDesktop || open) && !isCollapsed,
);
const shownWidth = $derived(
	clampSidebarWidth(Math.min($sidebarWidth, $sidebarDockWidthLimit)),
);
const knowledgePending = $derived(
	$navigating?.to?.url.pathname === "/knowledge",
);
// Collapsed-rail unseen-activity indicator (ADR-0043 #3, revised): the dot on
// the LogoMark/expand-toggle button means "the sidebar holds something unseen",
// not "a chat is open" (that read as a notification badge on every chat). It is
// derived from the same store state the conversation rows use: a row shows its
// completed-Atlas badge when `atlasBadge.status === "succeeded"` and it is not
// the open conversation, and `markConversationAtlasBadgeSeen` clears both the
// row and this dot. No second notion of "seen".
const hasUnseenActivity = $derived(
	$conversations.some(
		(c) =>
			c.atlasBadge?.status === "succeeded" && c.id !== $currentConversationId,
	),
);

// ConversationList (which normally marks the open conversation's badge seen)
// is not mounted while collapsed, so apply the same store transition here.
$effect(() => {
	const openId = $currentConversationId;
	const open = $conversations.find((c) => c.id === openId);
	if (open?.atlasBadge) markConversationAtlasBadgeSeen(open.id);
});

// The dot is decorative (aria-hidden, no live region); the stable parent
// button's label carries the state. The "a chat is open" meaning is dropped:
// the sidebar already highlights the active row and the header shows the title.
const logoButtonLabel = $derived(
	hasUnseenActivity
		? `${$t("sidebar.expandSidebar")} — ${$t("sidebar.newActivityIndicator")}`
		: $t("sidebar.expandSidebar"),
);

async function handleNewConversation() {
	if (viewportStore.tier !== "desktop") {
		sidebarOpen.set(false);
	}
	await startNewChat((href) => goto(href));
}

function openSearchModal() {
	showSearchModal = true;
}

function closeSearchModal() {
	showSearchModal = false;
}

// The feature guide's Show me for the two controls this sidebar owns, Search
// and Projects. The guide stays on its own page for them (the sidebar is on
// every page), so the sidebar has to be showing the control when Show me asks:
//  - below desktop the sidebar is a drawer, and the drawer is shut: open it;
//  - on a desktop window whose sidebar is on its rail, the rail has a Search
//    button (it carries the marker) but no Projects: expand the rail for those.
// This only reads the request. The control's own marker takes it
// (`spotlightTarget`), as the Projects header does when the expanded sidebar
// draws it.
//
// It is a plain subscription made while the component initialises, not an
// `$effect`, and the order is the point. Below desktop the drawer stays mounted
// while it is shut: it is hidden with opacity, a transform and
// `pointer-events: none`, none of which takes its layout away, so the Search
// button and the Projects header have layout, and their markers take a request in
// the very call that sets it. A store tells its subscribers in the order they
// subscribed, and this script runs before the actions of its template and of its
// children, so this subscriber hears of the request first and finds it still
// waiting. An `$effect` runs after the update, when the marker has taken the
// request and the effect reads `null`: the drawer would stay shut, and the ring
// would play on a button nobody can see (`Sidebar.test.ts` fails with an effect).
//
// Nothing here looks at the sidebar again when the person shuts it: the
// subscription is told of requests, and of nothing else. The server never gets
// here (a module-level store is shared by every request it renders).
function openForShowMe(request: SpotlightRequest | null) {
	const spotlight = pendingSpotlight(request);
	if (spotlight !== "sidebar.search" && spotlight !== "sidebar.projects") {
		return;
	}
	if (viewportStore.tier !== "desktop") {
		sidebarOpen.set(true);
	} else if (spotlight === "sidebar.projects") {
		sidebarCollapsed.set(false);
	}
}
if (browser) onDestroy(spotlightRequest.subscribe(openForShowMe));

function isMacPlatform(): boolean {
	if (!browser) return false;
	const nav = navigator as Navigator & {
		userAgentData?: { platform?: string };
	};
	const platform = nav.userAgentData?.platform ?? nav.platform ?? "";
	return /mac/i.test(platform);
}

// Displayed as a static hint chip in the search pill (~:296-304); computed
// once since the platform doesn't change during a session.
const searchShortcutHint = isMacPlatform() ? "⌘K" : "Ctrl+K";

/**
 * Global ⌘K (mac) / Ctrl+K shortcut for Workspace Search (Task 6 / A3).
 *
 * Unlike the bare `/` shortcut in MessageInput.svelte, this is a modifier
 * chord — it never collides with ordinary typing — so it must fire even
 * when focus is inside a text input/textarea/contenteditable (the chat
 * composer textarea is the primary focus target on this page, and every
 * comparable app — Slack, Linear, Notion, VS Code — opens its Cmd/Ctrl+K
 * palette from inside a text field). Only no-ops while the search modal is
 * already open — cross-modal stacking is out of scope; this only guards
 * SearchModal's own open state.
 */
function handleSearchShortcut(event: KeyboardEvent) {
	const isSearchShortcut =
		(event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
	if (!isSearchShortcut) return;
	if (showSearchModal) return;
	event.preventDefault();
	openSearchModal();
}

function toggleCollapse() {
	if (isDesktop) {
		toggleSidebarCollapsed();
	}
}

function startResize(event: PointerEvent) {
	if (!canResize || resize || !event.isPrimary || event.button !== 0) return;
	// As the drawer expands, a draggable conversation can move under the original
	// press. Its native drag would cancel the divider's captured pointer.
	event.preventDefault();
	const handle = event.currentTarget as HTMLButtonElement;
	handle.focus({ preventScroll: true });
	handle.setPointerCapture(event.pointerId);
	resize = { pointerId: event.pointerId, x: event.clientX, width: shownWidth };
}

function moveResize(event: PointerEvent) {
	if (resize?.pointerId !== event.pointerId) return;
	resizeSidebar(resize.width + event.clientX - resize.x);
}

function finishResize(event: PointerEvent) {
	if (resize?.pointerId === event.pointerId) resize = null;
}

$effect(() => {
	if (!canResize) resize = null;
});

function handleResizeKeydown(event: KeyboardEvent) {
	if (!canResize) return;
	if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
		event.preventDefault();
		const delta = event.key === "ArrowRight" ? 16 : -16;
		resizeSidebar(shownWidth + delta);
	}
	if (event.key === "Home") {
		event.preventDefault();
		resizeSidebar(SIDEBAR_DEFAULT_WIDTH);
	}
}

function navigateAndClose(path: string) {
	accountOpen = false;
	if (viewportStore.tier !== "desktop") {
		sidebarOpen.set(false);
	}
	goto(path);
}

// The Guide button is present in both sidebar views. `page` is read through a rune, so the sidebar, which stays mounted from
// one page to the next, follows the person to the guide and away from it.
const guidePath = appPlacePath("guide");
const onGuidePage = $derived(page.url.pathname === guidePath);

function openGuide() {
	navigateAndClose(guidePath);
}

function requestLogout() {
	accountTrigger?.focus({ preventScroll: true });
	accountOpen = false;
	showLogoutConfirm = true;
}

async function handleLogout() {
	try {
		await logout();
		clearClientAccountState();
		await goto("/login", { invalidateAll: true });
		await invalidateAll();
	} catch (error) {
		console.error("Logout failed:", error);
	}
}

function confirmLogout() {
	showLogoutConfirm = false;
	void handleLogout();
}

function cancelLogout() {
	showLogoutConfirm = false;
}

onMount(() => {
	// isDesktop is derived from viewportStore, which follows resize and
	// orientation changes once `initViewportTracking()` has run (Slice 0). Until
	// then it keeps the server's default, "desktop", and only the composer and the
	// model selector used to start it: on a page without a composer that was
	// loaded directly (a reload of Settings, the Knowledge Base or the guide) a
	// phone's sidebar took itself for a desktop one, the header's button toggled
	// the rail instead of opening the drawer, and the guide's Show me found no
	// drawer to open. So the sidebar starts it. Calling it again is safe (it
	// refreshes the store each time and registers its listeners once), and there
	// is nothing to undo when the sidebar goes: the listeners belong to the page
	// and are shared with the composer (`viewport.svelte.ts`).
	initViewportTracking();
	// Only the transition-enable timing guard remains here.
	requestAnimationFrame(() => {
		transitionsEnabled = true;
	});
});
</script>

<svelte:window bind:innerWidth={viewportWidth} onkeydown={handleSearchShortcut} />

<!-- Mobile Overlay -->
{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="mobile-overlay fixed inset-0 z-scrim bg-surface-overlay/50 backdrop-blur-sm"
		in:overlayFade={{ duration: MOTION_DURATION.emphasis }}
		out:overlayFade={{ duration: MOTION_DURATION.standard }}
		onclick={() => sidebarOpen.set(false)}
	></div>
{/if}

<!-- Sidebar -->
<aside
	id="app-sidebar"
	bind:this={drawer}
	inert={!isDesktop && !open}
	data-sidebar-drawer
	class="sidebar-panel fixed inset-y-0 left-0 z-drawer flex h-[100dvh] max-w-[100vw] flex-col border-r border-border bg-surface-overlay shadow-lg"
	class:-translate-x-[105%]={!open}
	class:translate-x-0={open}
	class:opacity-0={!open && !isDesktop}
	class:opacity-100={open || isDesktop}
	class:pointer-events-none={!open && !isDesktop}
	class:sidebar-collapsed={isCollapsed}
	class:transitions-enabled={transitionsEnabled}
	class:sidebar-resizing={Boolean(resize)}
	style:width={hasResizeWidth && !isCollapsed ? `${shownWidth}px` : undefined}
>
	<!-- Sidebar Header -->
	<div class="sidebar-head">
		{#if !isCollapsed}
			<div class="flex min-w-0 items-center gap-2">
				<span data-testid="sidebar-logo" class="flex shrink-0 items-center">
					<LogoMark size={20} />
				</span>
				<div class="overflow-hidden whitespace-nowrap text-[20px] font-sans font-semibold tracking-[-0.03em] text-text-primary opacity-90 transition-opacity duration-150">
					AlfyAI
				</div>
				{#if appVersion}
					<AppVersionBadge
						compactVersion={appVersion.compact}
						fullVersion={appVersion.full}
						onClick={onAppVersionClick}
					/>
				{/if}
			</div>
		{:else}
			<!-- Collapsed rail: the centered mark is also the expand affordance. -->
			<div class="sb-rail-action">
				<button
					type="button"
					data-testid="sidebar-logo"
					class="btn-icon-bare"
					onclick={toggleCollapse}
					aria-label={logoButtonLabel}
					aria-describedby={`${sidebarId}-expand`}
				>
					<LogoMark size={20} />
					{#if hasUnseenActivity}
						<span
							class="unseen-activity-dot"
							data-testid="unseen-activity-indicator"
							aria-hidden="true"
						></span>
					{/if}
				</button>
				{@render railTip('expand', logoButtonLabel)}
			</div>
		{/if}

		<!-- Desktop: Collapse/Expand toggle (expanded state only; in collapsed
		     state the logo mark itself expands the sidebar). -->
		{#if !isCollapsed}
			<button
				class="desktop-only btn-icon-bare ml-auto"
				onclick={toggleCollapse}
				aria-label={$t('sidebar.collapseSidebar')}
				title={$t('sidebar.collapseSidebar')}
			>
				<ChevronLeft size={18} strokeWidth={2.2} aria-hidden="true" />
		</button>
		{/if}

		<!-- Mobile: Close button -->
		<button
			class="mobile-only btn-icon-bare ml-auto"
			bind:this={closeDrawerButton}
			onclick={() => sidebarOpen.set(false)}
			aria-label={$t('sidebar.closeSidebar')}
		>
			<X size={18} strokeWidth={2} aria-hidden="true" />
		</button>
	</div>

	{#snippet railTip(id: string, label: string)}
		<span class="tooltip-bubble sb-rail-tip" role="tooltip" id={`${sidebarId}-${id}`}>{label}</span>
	{/snippet}
	{#snippet knowledgeButton()}
		<button
			type="button"
			class={isCollapsed ? 'btn-icon-bare' : 'btn-secondary btn-sm'}
			onclick={() => navigateAndClose('/knowledge')}
			title={!isCollapsed ? $t('sidebar.knowledgeBase') : undefined}
			aria-label={$t('sidebar.openKnowledgeBase')}
			aria-describedby={isCollapsed ? `${sidebarId}-knowledge` : undefined}
			aria-busy={knowledgePending}
			aria-current={page.url.pathname === '/knowledge' ? 'page' : undefined}
		>
			{#if knowledgePending}
				<Spinner size={16} />
			{:else}
				<BookOpen size={16} strokeWidth={1.9} aria-hidden="true" />
			{/if}
			{#if !isCollapsed}<span class="btn-label">{$t('sidebar.knowledgeBase')}</span>{/if}
		</button>
	{/snippet}
	{#snippet guideButton()}
		<button
			type="button"
			class={isCollapsed ? 'btn-icon-bare' : 'btn-secondary btn-sm'}
			onclick={openGuide}
			title={!isCollapsed ? $t('sidebar.guide') : undefined}
			aria-label={$t('sidebar.guide')}
			aria-describedby={isCollapsed ? `${sidebarId}-guide` : undefined}
			aria-current={onGuidePage ? 'page' : undefined}
		>
			<CircleQuestionMark size={16} strokeWidth={1.9} aria-hidden="true" />
			{#if !isCollapsed}<span class="btn-label">{$t('sidebar.guide')}</span>{/if}
		</button>
	{/snippet}

	<div class="sidebar-actions" class:collapsed-rail={isCollapsed}>
		<div class:sb-rail-action={isCollapsed}>
			<button
				type="button"
				data-testid="new-conversation"
				class={isCollapsed ? 'btn-icon-bare' : 'btn-secondary btn-block'}
				onclick={handleNewConversation}
				aria-label={$t('sidebar.newChat')}
				aria-describedby={isCollapsed ? `${sidebarId}-new` : undefined}
			>
				<MessageSquarePlus size={18} strokeWidth={2} class="text-accent" aria-hidden="true" />
				{#if !isCollapsed}<span class="btn-label">{$t('sidebar.newChat')}</span>{/if}
			</button>
			{#if isCollapsed}{@render railTip('new', $t('sidebar.newChat'))}{/if}
		</div>
		<div class:sb-rail-action={isCollapsed}>
			<button
				type="button"
				class={isCollapsed ? 'btn-icon-bare' : 'sb-search'}
				data-testid="sidebar-search"
				use:spotlightTarget={"sidebar.search"}
				onclick={openSearchModal}
				aria-label={$t('sidebar.searchConversations')}
				aria-describedby={isCollapsed ? `${sidebarId}-search` : undefined}
			>
				<Search size={isCollapsed ? 18 : 15} strokeWidth={2.1} aria-hidden="true" />
				{#if !isCollapsed}
					<span class="btn-label">{$t('sidebar.search')}</span>
					<kbd class="search-shortcut-hint" data-testid="search-shortcut-hint" aria-hidden="true">{searchShortcutHint}</kbd>
				{/if}
			</button>
			{#if isCollapsed}{@render railTip('search', $t('sidebar.search'))}{/if}
		</div>
		{#if isCollapsed}
			<div class="sb-rail-action">
				{@render knowledgeButton()}
				{@render railTip('knowledge', $t('sidebar.knowledgeBase'))}
			</div>
			<div class="sb-rail-action">
				{@render guideButton()}
				{@render railTip('guide', $t('sidebar.guide'))}
			</div>
		{:else}
			<div class="sb-pair" data-testid="sidebar-link-pair">
				{@render knowledgeButton()}
				{@render guideButton()}
			</div>
		{/if}
	</div>

	<div data-testid="sidebar-scroll" class="sidebar-scroll">
		{#if !isCollapsed}
			<ConversationList initialConversations={conversationsData} initialProjects={projectsData} />
		{/if}
	</div>

	<div class="sidebar-foot">
		<div class="min-w-0 flex-1" class:sb-rail-action={isCollapsed}>
			<button
				type="button"
				bind:this={accountTrigger}
				class={isCollapsed ? 'btn-icon-bare' : 'sb-account'}
				onclick={() => (accountOpen = !accountOpen)}
				aria-label={$t('sidebar.accountMenu')}
				aria-describedby={isCollapsed ? `${sidebarId}-account` : undefined}
				aria-haspopup="menu"
				aria-expanded={accountOpen}
			>
				<AvatarCircle
					userId={user?.id ?? 'default'}
					name={user?.displayName ?? null}
					profilePicture={$avatarState.profilePicture}
					cacheBuster={$avatarState.cacheBuster}
					size={isCollapsed ? 26 : 28}
				/>
				{#if !isCollapsed}
					<span class="sb-account-text">
						<span class="btn-label sb-account-name" title={user?.displayName ?? undefined}>{user?.displayName ?? $t('sidebar.profile')}</span>
						<span class="btn-label sb-account-mail" title={user?.email}>{user?.email ?? ''}</span>
					</span>
				{/if}
			</button>
			{#if isCollapsed}{@render railTip('account', $t('sidebar.accountMenu'))}{/if}
		</div>
		{#if !isCollapsed}
			<button
				type="button"
				class="btn-icon-bare"
				onclick={() => navigateAndClose('/settings')}
				title={$t('sidebar.settings')}
				aria-label={$t('sidebar.openSettings')}
			>
				<Settings size={18} strokeWidth={2} aria-hidden="true" />
			</button>
		{/if}
	</div>

	<Menu open={accountOpen} trigger={accountTrigger} label={$t('sidebar.accountMenu')}
		onClose={() => (accountOpen = false)} side="above">
		{#if !isDesktop && user?.email}
			<div class="menu-label truncate" title={user.email}>{user.email}</div>
		{/if}
		<button type="button" class="menu-item" role="menuitem" onclick={() => navigateAndClose('/settings')}>
			<Settings size={16} strokeWidth={2} aria-hidden="true" />
			<span class="menu-text">{$t('sidebar.settings')}</span>
		</button>
		<button type="button" class="menu-item menu-item--danger" role="menuitem" onclick={requestLogout}>
			<LogOut size={16} strokeWidth={2} aria-hidden="true" />
			<span class="menu-text">{$t('sidebar.logout')}</span>
		</button>
	</Menu>

	{#if canResize}
		<button
			type="button"
			class="sidebar-resize-handle"
			aria-label={$t('sidebar.resizeSidebar')}
			title={$t('sidebar.resizeSidebar')}
			onpointerdown={startResize}
			onpointermove={moveResize}
			onpointerup={finishResize}
			onpointercancel={finishResize}
			onlostpointercapture={finishResize}
			onkeydown={handleResizeKeydown}
			ondblclick={() => resizeSidebar(SIDEBAR_DEFAULT_WIDTH)}
		></button>
	{/if}
</aside>

<SearchModal isOpen={showSearchModal} onClose={closeSearchModal} />

{#if showLogoutConfirm}
	<ConfirmDialog
		title={$t('sidebar.logoutConfirmTitle')}
		message={$t('sidebar.logoutConfirmBody')}
		confirmText={$t('sidebar.logoutConfirmAction')}
		cancelText={$t('common.cancel')}
		confirmVariant="danger"
		onConfirm={confirmLogout}
		onCancel={cancelLogout}
	/>
{/if}

<style>
	.sidebar-panel {
		max-width: 100vw;
		transition: none;
	}

	.sidebar-panel.transitions-enabled {
		transition:
			width var(--duration-emphasis) var(--ease-emphasis),
			translate var(--duration-emphasis) var(--ease-emphasis),
			opacity var(--duration-standard) var(--ease-out);
	}

	.sidebar-panel.sidebar-collapsed {
		width: var(--sidebar-rail-w);
	}

	.sidebar-panel.sidebar-resizing {
		transition: none;
		user-select: none;
	}

	@media (max-width: 1023px) {
		.sidebar-panel.transitions-enabled:not(.translate-x-0) {
			transition-duration: var(--duration-standard);
			transition-timing-function: var(--ease-in);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.sidebar-panel.transitions-enabled {
			transition: none;
		}
	}

	.sidebar-resize-handle {
		position: absolute;
		top: 0;
		right: 0;
		z-index: 2;
		width: 8px;
		touch-action: none;
		height: 100%;
		cursor: col-resize;
		background: transparent;
		border: 0;
		padding: 0;
	}

	.sidebar-resize-handle::after {
		content: '';
		position: absolute;
		top: 0;
		right: 0;
		width: 2px;
		height: 100%;
		background: transparent;
	}

	.sidebar-resize-handle:hover::after,
	.sidebar-resize-handle:focus-visible::after {
		background: var(--accent);
	}

	/* Collapsed-rail active-conversation indicator (ADR-0043 #3): a small
	   corner dot on the LogoMark/expand-toggle button — distinct from a
	   border/strip so it never reads as an accent on New Chat. */
	.unseen-activity-dot {
		position: absolute;
		top: 4px;
		right: 4px;
		width: 7px;
		height: 7px;
		border-radius: 9999px;
		background: var(--accent);
		box-shadow: 0 0 0 2px var(--surface-overlay);
		pointer-events: none;
	}

	@media (max-width: 1023px) {
		.sidebar-panel {
			width: 100vw;
		}
	}

	@media (min-width: 1024px) {
		.sidebar-panel {
			position: relative !important;
			inset: auto !important;
			flex: 0 0 auto;
			width: 300px;
			transform: translateX(0) !important;
			translate: 0 !important;
			opacity: 1 !important;
		}

		.sidebar-panel.sidebar-collapsed {
			width: var(--sidebar-rail-w);
		}

		.mobile-overlay {
			display: none !important;
		}

		.mobile-only {
			display: none !important;
		}

		.desktop-only {
			display: inline-flex !important;
		}
	}

	@media (max-width: 1023px) {
		.desktop-only {
			display: none !important;
		}

		.mobile-only {
			display: inline-flex !important;
		}
	}
</style>
