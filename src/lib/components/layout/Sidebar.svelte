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
	toggleSidebarCollapsed,
	clampSidebarWidth,
	SIDEBAR_DEFAULT_WIDTH,
	currentConversationId,
	searchModalOpenRequested,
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
import { reducedMotionAware } from "$lib/utils/motion";
import { startNewChat } from "$lib/client/new-chat";
import ConversationList from "../sidebar/ConversationList.svelte";
import SearchModal from "../search/SearchModal.svelte";
import AvatarCircle from "../ui/AvatarCircle.svelte";
import ConfirmDialog from "../ui/ConfirmDialog.svelte";
import Spinner from "../ui/Spinner.svelte";
import LogoMark from "../chat/LogoMark.svelte";
import AppVersionBadge from "./AppVersionBadge.svelte";
import {
	ChevronRight,
	ChevronLeft,
	X,
	FilePen,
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
let transitionsEnabled = $state(false);
let resizing = $state(false);

const isCollapsed = $derived(
	isDesktop && ($sidebarCollapsed || $sidebarFoldedForPanel),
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

// Drains cross-component open requests (e.g. Header's mobile menu Search
// row, which has no direct access to this component's local modal state).
$effect(() => {
	if ($searchModalOpenRequested) {
		searchModalOpenRequested.set(false);
		openSearchModal();
	}
});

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
// `pointer-events: none`, none of which takes its layout away, so the search
// pill and the Projects header have layout, and their markers take a request in
// the very call that sets it. A store tells its subscribers in the order they
// subscribed, and this script runs before the actions of its template and of its
// children, so this subscriber hears of the request first and finds it still
// waiting. An `$effect` runs after the update, when the marker has taken the
// request and the effect reads `null`: the drawer would stay shut, and the ring
// would play on a pill nobody can see (`Sidebar.test.ts` fails with an effect).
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
	if (!isDesktop || isCollapsed) return;
	resizing = true;
	const startX = event.clientX;
	const startWidth = $sidebarWidth;
	const target = event.currentTarget as HTMLElement;
	target.setPointerCapture(event.pointerId);

	const handleMove = (moveEvent: PointerEvent) => {
		sidebarWidth.set(
			clampSidebarWidth(startWidth + moveEvent.clientX - startX),
		);
	};
	const handleUp = () => {
		resizing = false;
		window.removeEventListener("pointermove", handleMove);
		window.removeEventListener("pointerup", handleUp);
	};
	window.addEventListener("pointermove", handleMove);
	window.addEventListener("pointerup", handleUp, { once: true });
}

function handleResizeKeydown(event: KeyboardEvent) {
	if (!isDesktop || isCollapsed) return;
	if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
		event.preventDefault();
		const delta = event.key === "ArrowRight" ? 16 : -16;
		sidebarWidth.set(clampSidebarWidth($sidebarWidth + delta));
	}
	if (event.key === "Home") {
		event.preventDefault();
		sidebarWidth.set(SIDEBAR_DEFAULT_WIDTH);
	}
}

function navigateAndClose(path: string) {
	if (viewportStore.tier !== "desktop") {
		sidebarOpen.set(false);
	}
	goto(path);
}

// The feature guide's "?" (beside the version badge, and in the collapsed
// rail). `page` is read through a rune, so the sidebar, which stays mounted from
// one page to the next, follows the person to the guide and away from it.
const guidePath = appPlacePath("guide");
const onGuidePage = $derived(page.url.pathname === guidePath);

function openGuide() {
	navigateAndClose(guidePath);
}

function requestLogout() {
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

<svelte:window onkeydown={handleSearchShortcut} />

<!-- Mobile Overlay -->
{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="mobile-overlay fixed inset-0 z-scrim bg-surface-overlay/50 backdrop-blur-sm"
		transition:overlayFade={{ duration: 250 }}
		onclick={() => sidebarOpen.set(false)}
	></div>
{/if}

<!-- Sidebar -->
<aside
	data-sidebar-drawer
	class="sidebar-panel fixed inset-y-0 left-0 z-drawer flex h-[100dvh] max-w-[100vw] flex-col border-r border-border bg-surface-overlay shadow-lg"
	class:-translate-x-[105%]={!open}
	class:translate-x-0={open}
	class:opacity-0={!open && !isDesktop}
	class:opacity-100={open || isDesktop}
	class:pointer-events-none={!open && !isDesktop}
	class:sidebar-collapsed={isCollapsed}
	class:transitions-enabled={transitionsEnabled}
	class:sidebar-resizing={resizing}
	style:width={isDesktop && !isCollapsed ? `${$sidebarWidth}px` : undefined}
>
	<!-- Sidebar Header -->
	<div
		class="sidebar-header flex h-[64px] shrink-0 items-center border-b border-border"
		class:justify-between={!isCollapsed}
		class:justify-center={isCollapsed}
		class:px-3={!isCollapsed}
		class:px-0={isCollapsed}
	>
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
				<!-- The feature guide. Outside the version's `{#if}`: the version
				     arrives after hydration and the "?" must not wait for it. The
				     badge answers "what's new", this answers "what can it do". -->
				<button
					type="button"
					class="guide-link relative flex h-[17px] w-[17px] shrink-0 cursor-pointer items-center justify-center rounded-full text-icon-muted transition-colors duration-150 hover:text-icon-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={openGuide}
					title={$t('guide.title')}
					aria-label={$t('guide.title')}
					aria-current={onGuidePage ? 'page' : undefined}
				>
					<CircleQuestionMark size={15} strokeWidth={2.1} aria-hidden="true" />
				</button>
			</div>
		{:else}
			<!-- Collapsed rail: the centered mark is also the expand affordance. -->
			<button
				type="button"
				data-testid="sidebar-logo"
				class="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 hover:bg-surface-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
				onclick={toggleCollapse}
				aria-label={logoButtonLabel}
				title={logoButtonLabel}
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
		{/if}

		<!-- Desktop: Collapse/Expand toggle (expanded state only; in collapsed
		     state the logo mark itself expands the sidebar). -->
		{#if !isCollapsed}
			<button
				class="desktop-only btn-icon-bare compose-btn ml-auto"
				onclick={toggleCollapse}
				aria-label={$t('sidebar.collapseSidebar')}
				title={$t('sidebar.collapseSidebar')}
			>
				<ChevronLeft size={20} strokeWidth={2.2} aria-hidden="true" />
		</button>
		{/if}

		<!-- Mobile: Close button -->
		<button
			class="mobile-only btn-icon-bare ml-auto"
			onclick={() => sidebarOpen.set(false)}
			aria-label={$t('sidebar.closeSidebar')}
		>
			<X size={24} strokeWidth={2} aria-hidden="true" />
		</button>
	</div>

	<!-- Search + New Chat -->
	<div class="shrink-0 py-2" class:px-3={!isCollapsed} class:px-0={isCollapsed}>
		{#if isCollapsed}
			<!-- Icon-only when collapsed. -->
			<div class="collapsed-rail relative flex w-full flex-col items-center gap-2">
				<button
					data-testid="new-conversation"
					class="compose-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-accent transition-colors duration-150 hover:text-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={handleNewConversation}
					title={$t('sidebar.newChat')}
					aria-label={$t('sidebar.newChat')}
				>
				<FilePen size={19} strokeWidth={2.1} aria-hidden="true" />
				</button>
				<button
					type="button"
					class="compose-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-icon-muted transition-colors duration-150 hover:text-icon-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					use:spotlightTarget={"sidebar.search"}
					onclick={openSearchModal}
					title={$t('sidebar.search')}
					aria-label={$t('sidebar.searchConversations')}
				>
				<Search size={19} strokeWidth={2.1} aria-hidden="true" />
				</button>
				<button
					type="button"
					class="compose-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-icon-muted transition-colors duration-150 hover:text-icon-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={() => navigateAndClose('/knowledge')}
					title={$t('sidebar.knowledgeBase')}
					aria-label={$t('sidebar.openKnowledgeBase')}
					aria-busy={knowledgePending}
				>
				{#if knowledgePending}
					<Spinner size={18} />
					{:else}
					<BookOpen size={19} strokeWidth={2.1} aria-hidden="true" />
				{/if}
			</button>
				<!-- The feature guide: the rail shows only the logo, so the "?" beside
				     the version badge is not drawn here. -->
				<button
					type="button"
					class="guide-rail-link compose-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-icon-muted transition-colors duration-150 hover:text-icon-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={openGuide}
					title={$t('guide.title')}
					aria-label={$t('guide.title')}
					aria-current={onGuidePage ? 'page' : undefined}
				>
					<CircleQuestionMark size={19} strokeWidth={2.1} aria-hidden="true" />
				</button>
		</div>
	{:else}
		<!-- Expanded: search pill + compose icon in a single row -->
		<div class="flex items-center gap-2">
			<!-- Search pill. It gives way, not the icons beside it: `min-w-0` lets it shrink
			     below its label and shortcut chip (a flex item will not go below its content
			     otherwise, and at the sidebar's narrowest it pushed Knowledge Base past the
			     sidebar's edge, under the page), and as a size container it drops the chip
			     when there is no room for it (Task 9b). -->
			<button
				type="button"
				class="search-pill @container flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm text-text-muted transition-colors duration-150 hover:border-border-focus hover:bg-surface-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
				use:spotlightTarget={"sidebar.search"}
				onclick={openSearchModal}
				aria-label={$t('sidebar.searchConversations')}
			>
				<Search size={15} strokeWidth={2.1} class="shrink-0 text-icon-muted" aria-hidden="true" />
					<span class="flex-1 truncate">{$t('sidebar.search')}</span>
					<kbd
						class="search-shortcut-hint shrink-0 @max-[7.5rem]:hidden rounded border border-border px-1.5 py-0.5 font-sans text-[11px] text-text-muted"
						data-testid="search-shortcut-hint"
						aria-hidden="true"
					>{searchShortcutHint}</kbd>
				</button>
				<!-- New chat compose button -->
				<button
					data-testid="new-conversation"
					class="compose-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-accent transition-colors duration-150 hover:text-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={handleNewConversation}
					title={$t('sidebar.newChat')}
					aria-label={$t('sidebar.newChat')}
				>
			<FilePen size={18} strokeWidth={2.1} aria-hidden="true" />
				</button>
				<button
					type="button"
					class="compose-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-icon-muted transition-colors duration-150 hover:text-icon-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={() => navigateAndClose('/knowledge')}
					title={$t('sidebar.knowledgeBase')}
					aria-label={$t('sidebar.openKnowledgeBase')}
					aria-busy={knowledgePending}
				>
			{#if knowledgePending}
					<Spinner size={18} />
				{:else}
					<BookOpen size={18} strokeWidth={2.1} aria-hidden="true" />
				{/if}
				</button>
			</div>
		{/if}
	</div>

	<!-- Conversation list -->
	<div data-testid="sidebar-scroll" class="flex-1 overflow-y-auto py-sm" class:px-sm={!isCollapsed} class:px-1={isCollapsed} style="pointer-events: auto;">
		{#if !isCollapsed}
			<ConversationList
				initialConversations={conversationsData}
				initialProjects={projectsData}
			/>
		{/if}
	</div>

	<!-- Bottom: Profile + Logout -->
	<div class="shrink-0 border-t border-border py-sm" class:px-0={isCollapsed} class:px-3={!isCollapsed}>
		{#if isCollapsed}
			<!-- Collapsed: two stacked icons with doubled gap -->
			<div class="flex flex-col items-center gap-2">
				<button
					type="button"
					class="profile-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={() => navigateAndClose('/settings')}
					title={$t('sidebar.settings')}
					aria-label={$t('sidebar.openSettings')}
				>
					<AvatarCircle
						userId={user?.id ?? 'default'}
						name={user?.displayName ?? null}
						profilePicture={$avatarState.profilePicture}
					cacheBuster={$avatarState.cacheBuster}
						size={22}
					/>
				</button>
		<button
				type="button"
				class="logout-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-icon-muted transition-colors duration-150 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
				onclick={requestLogout}
				title={$t('sidebar.logout')}
				aria-label={$t('sidebar.logout')}
			>
				<LogOut size={17} strokeWidth={2} aria-hidden="true" />
			</button>
		</div>
	{:else}
			<!-- Expanded: profile info (→ settings) + logout icon in one row -->
			<div class="flex items-center gap-2">
				<button
					type="button"
					class="profile-btn flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1.5 text-sm text-text-secondary transition-colors duration-150 hover:text-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
					onclick={() => navigateAndClose('/settings')}
					aria-label={$t('sidebar.openSettings')}
				>
					<AvatarCircle
						userId={user?.id ?? 'default'}
						name={user?.displayName ?? null}
						profilePicture={$avatarState.profilePicture}
					cacheBuster={$avatarState.cacheBuster}
						size={28}
					/>
					<div class="min-w-0 flex-1 text-left">
						<div class="truncate text-sm font-medium text-text-primary">{user?.displayName ?? $t('sidebar.profile')}</div>
						<div class="truncate text-xs text-text-muted">{user?.email ?? ''}</div>
					</div>
				</button>
			<button
				type="button"
				class="logout-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-icon-muted transition-colors duration-150 hover:text-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
				onclick={requestLogout}
				title={$t('sidebar.logout')}
				aria-label={$t('sidebar.logout')}
			>
				<LogOut size={17} strokeWidth={2} aria-hidden="true" />
			</button>
			</div>
		{/if}
	</div>

	{#if isDesktop && !isCollapsed}
		<button
			type="button"
			class="sidebar-resize-handle"
			aria-label={$t('sidebar.resizeSidebar')}
			title={$t('sidebar.resizeSidebar')}
			onpointerdown={startResize}
			onkeydown={handleResizeKeydown}
			ondblclick={() => sidebarWidth.set(SIDEBAR_DEFAULT_WIDTH)}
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
			width 240ms cubic-bezier(0.22, 1, 0.36, 1),
			transform 240ms cubic-bezier(0.22, 1, 0.36, 1),
			translate 240ms cubic-bezier(0.22, 1, 0.36, 1),
			opacity 180ms cubic-bezier(0.22, 1, 0.36, 1),
			background-color 150ms cubic-bezier(0.4, 0, 0.2, 1),
			border-color 150ms cubic-bezier(0.4, 0, 0.2, 1);
	}

	.sidebar-panel.sidebar-collapsed {
		width: 48px;
		overflow: hidden;
	}

	.sidebar-panel.sidebar-resizing {
		transition: none;
		user-select: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.sidebar-panel.transitions-enabled {
			transition: none;
		}
	}

	.sidebar-resize-handle {
		position: absolute;
		top: 0;
		right: -5px;
		z-index: 2;
		width: 10px;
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
		right: 4px;
		width: 2px;
		height: 100%;
		background: transparent;
	}

	.sidebar-resize-handle:hover::after,
	.sidebar-resize-handle:focus-visible::after {
		background: var(--accent);
	}

	.search-pill {
		background: color-mix(in srgb, var(--surface-elevated) 60%, var(--surface-overlay) 40%);
	}

	.search-pill:hover {
		background: var(--surface-page);
	}

	.search-shortcut-hint {
		background: color-mix(in srgb, var(--border-default) 14%, transparent 86%);
		line-height: 1.4;
	}

	/* No keyboard chord on a touch screen (FB-9): the chip is plain wasted space
	   there, and its width goes back to the label. The query is the one
	   `isTouchDevice()` asks (`chordsAreDrawn()` in keyboard-shortcuts.ts); a
	   rule here, not a conditional, because the sidebar is rendered on the
	   server, which cannot know the pointer. */
	@media (hover: none) and (pointer: coarse) {
		.search-shortcut-hint {
			display: none;
		}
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

	.compose-btn {
		min-height: var(--hit);
		min-width: var(--hit);
		border: 1px solid transparent;
	}

	.compose-btn:hover {
		background: color-mix(in srgb, var(--border-default) 18%, transparent 82%);
		border-color: var(--border-default);
	}

	@media (prefers-reduced-motion: reduce) {
		.compose-btn {
			transition: none;
		}
	}

	.logout-btn {
		border: 1px solid transparent;
	}

	.logout-btn:hover {
		background: color-mix(in srgb, var(--border-default) 18%, transparent 82%);
		border-color: var(--border-default);
	}

	.profile-btn {
		border: 1px solid transparent;
		border-radius: 0.5rem;
	}

	.profile-btn:hover {
		background: color-mix(in srgb, var(--border-default) 18%, transparent 82%);
		border-color: var(--border-default);
	}

	/* The feature guide's "?" beside the version badge (design 3.1): a quiet
	   circle as tall as the badge (11px text, 2px padding and a 1px border either
	   side: 17px), so it sits in the header's row without growing it. It is not
	   `.btn-icon-bare` or `.compose-btn`: the touch rule stretches those to 44px. */
	.guide-link {
		border: 1px solid transparent;
	}

	.guide-link:hover {
		background: color-mix(in srgb, var(--border-default) 18%, transparent 82%);
		border-color: var(--border-default);
	}

	/* On the guide the "?" shows as active, here and in the collapsed rail: the
	   accent glyph on a tint of it, which reads as "you are here" and not as an
	   action, as the rail's accent New chat does. */
	.guide-link[aria-current='page'],
	.guide-rail-link[aria-current='page'] {
		color: var(--accent);
		background: color-mix(in srgb, var(--accent) 14%, transparent);
	}

	/* A finger needs 44px, and the header is 64px tall, so the touch area is a
	   pseudo-element, not a taller button. It is 44px square: 13.5px past the
	   circle above and below, 19px past it on the far side and only the 8px gap
	   towards the badge, so that it never covers the badge. `inset` is measured
	   from the padding box, which is the circle less its 1px border, hence the
	   1px more on each side. */
	@media (max-width: 767px) {
		.guide-link::after {
			content: '';
			position: absolute;
			inset: -14.5px -20px -14.5px -9px;
		}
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
			width: 48px;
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
