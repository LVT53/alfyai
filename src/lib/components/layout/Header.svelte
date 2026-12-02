<script lang="ts">
import { goto, invalidateAll } from "$app/navigation";
import { onMount } from "svelte";
import { spotlightTarget } from "$lib/actions/spotlight";
import { appPlacePath } from "$lib/app-places";
import { logout } from "$lib/client/api/auth";
import { clearClientAccountState } from "$lib/client/session-boundary";
import { showToast } from "$lib/stores/toast";
import { t } from "$lib/i18n";
import {
	BookOpen,
	CircleQuestionMark,
	Menu,
	User,
	Plus,
	Search,
	LogOut,
	VenetianMask,
} from "@lucide/svelte";
import { startNewChat } from "$lib/client/new-chat";
import {
	portal,
	setMenuBaseBackground,
	updateMenuPosition,
	setupMenuSync,
} from "$lib/utils/popup-menu";
import {
	sidebarOpen,
	toggleSidebarCollapsed,
	currentConversationId,
	landingIncognitoArmed,
	landingIncognitoArmVisible,
	requestSearchModalOpen,
} from "$lib/stores/ui";
import { viewportStore } from "$lib/utils/viewport.svelte";
import ConversationTitleText from "$lib/components/chat/ConversationTitleText.svelte";
import { conversationDisplayTitle } from "$lib/shared/conversation-title";
import LogoMark from "$lib/components/chat/LogoMark.svelte";
import ConfirmDialog from "$lib/components/ui/ConfirmDialog.svelte";

let {
	conversationTitle = null,
	conversationIsIncognito = false,
}: {
	conversationTitle?: string | null;
	/** Incognito, one-way — draws the 16px mask mark before the title. */
	conversationIsIncognito?: boolean;
} = $props();

let mobileMenuOpen = $state(false);
let menuRef = $state<HTMLDivElement | undefined>(undefined);
let triggerRef = $state<HTMLButtonElement | undefined>(undefined);
let menuPositionStyle = $state("");
let menuBaseBackground = $state("var(--surface-elevated)");
let showLogoutConfirm = $state(false);

// ADR-0043: logging out asks first, here as in the sidebar (same words), and
// the menu closes so the question is not drawn over an open menu.
function requestLogout() {
	mobileMenuOpen = false;
	showLogoutConfirm = true;
}

function confirmLogout() {
	showLogoutConfirm = false;
	void handleLogout();
}

function cancelLogout() {
	showLogoutConfirm = false;
}

async function handleLogout() {
	try {
		await logout();
		clearClientAccountState();
		mobileMenuOpen = false;
		await goto("/login", { invalidateAll: true });
		await invalidateAll();
	} catch (error) {
		console.error("Logout failed:", error);
	}
}

function toggleSidebar() {
	if (viewportStore.tier === "desktop") {
		toggleSidebarCollapsed();
		return;
	}

	sidebarOpen.update((open) => !open);
}

async function handleNewConversation() {
	try {
		mobileMenuOpen = false;
		if (viewportStore.tier !== "desktop") {
			sidebarOpen.set(false);
		}
		await startNewChat((href) => goto(href));
	} catch (error) {
		console.error("Failed to create new conversation:", error);
		showToast({
			type: "error",
			message: $t("header.failedCreateConversation"),
			actionLabel: $t("common.tryAgain"),
			onAction: () => void handleNewConversation(),
		});
	}
}

/**
 * Incognito, one-way (docs/plans/incognito-one-way-spec.md §2). Arms the
 * SAME shared flag the landing page's own desktop mask button arms — see
 * stores/ui.ts — rather than a second implementation of what arming does.
 */
function armIncognito() {
	landingIncognitoArmed.set(true);
}

async function handleOpenKnowledge() {
	mobileMenuOpen = false;
	await goto("/knowledge");
}

// The feature guide's way in on a phone (design 3.1); the sidebar's own ways in
// are the "?" beside the version badge and the collapsed rail's button.
async function handleOpenGuide() {
	mobileMenuOpen = false;
	await goto(appPlacePath("guide"));
}

function handleOpenSearch() {
	mobileMenuOpen = false;
	// Sidebar owns the actual Workspace Search modal state and isn't a
	// parent/child of Header, so route the request through the shared `ui`
	// store instead of reaching into Sidebar directly (see Task 6 / A3).
	requestSearchModalOpen();
}

// The menu's width, in px. At the 188 it had, a row's label had 117px: "What
// AlfyAI can do" (122px) wrapped with "do" alone on a second line, as the
// Hungarian "Profil és beállítások" (125px) already did. At 200 it has 129px, and
// those two are the longest labels the menu has in either language.
const MENU_WIDTH = 200;

function doUpdatePosition() {
	if (!triggerRef) return;
	menuBaseBackground = setMenuBaseBackground() || "var(--surface-elevated)";
	updateMenuPosition(
		triggerRef,
		(style) => {
			menuPositionStyle = style;
		},
		MENU_WIDTH,
	);
}

function toggleMobileMenu(event: MouseEvent) {
	event.stopPropagation();
	if (!mobileMenuOpen) {
		doUpdatePosition();
	}
	mobileMenuOpen = !mobileMenuOpen;
}

function closeMobileMenu() {
	mobileMenuOpen = false;
}

function handleOutsideClick(event: MouseEvent) {
	const target = event.target as Node;
	if (
		mobileMenuOpen &&
		menuRef &&
		triggerRef &&
		!menuRef.contains(target) &&
		!triggerRef.contains(target)
	) {
		closeMobileMenu();
	}
}

onMount(() => {
	return setupMenuSync(() => mobileMenuOpen, doUpdatePosition);
});
</script>

<svelte:window onclick={handleOutsideClick} />

<header
	data-toast-avoid
	class="header-bar z-10 box-border grid h-[52px] w-full max-w-full flex-none grid-cols-[88px_minmax(0,1fr)_88px] items-center border-b border-border bg-surface-page pl-4 pr-4 pt-[max(0.35rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden"
	class:stage--incognito={conversationIsIncognito}
>
	<div class="flex min-w-0 items-center justify-start">
		<button
			class="btn-icon-bare mobile-sidebar-toggle"
			onclick={toggleSidebar}
			aria-label={$t('header.toggleSidebar')}
		>
			<Menu size={24} strokeWidth={2} aria-hidden="true" />
		</button>
	</div>

	<div class="pointer-events-none flex min-w-0 items-center justify-center gap-1.5 px-2">
			<span data-testid="mobile-header-logo" class="flex shrink-0 items-center">
				<LogoMark size={20} />
			</span>
			{#if conversationTitle}
				{#if conversationIsIncognito}
					<VenetianMask
						size={16}
						strokeWidth={1.8}
						class="shrink-0 text-text-muted"
						aria-label={$t('sidebar.incognitoMark')}
					/>
				{/if}
				<div
					class="max-w-full truncate text-center text-[13px] font-medium leading-5 text-text-primary"
					title={conversationDisplayTitle(conversationTitle, $t('chat.untitledConversation'))}
					aria-live="polite"
				>
					<ConversationTitleText title={conversationTitle} />
				</div>
			{/if}
		</div>

	<div class="flex min-w-0 items-center justify-end">

		<!-- Incognito, one-way (spec §2) — the only other place the flag can be
		     armed, mirroring the landing page's own desktop button and the same
		     visibility rule. Its 44px slot is reserved whether or not the button
		     is drawn (this column is 88px wide either way), so the wordmark
		     stays exactly where it is once a conversation exists — and, because
		     the side columns are the same width, stays centred in the bar. -->
		<div class="flex items-center justify-center">
			{#if $landingIncognitoArmVisible}
				<button
					class="btn-icon-bare hbtn"
					data-testid="incognito-arm-phone"
					use:spotlightTarget={"home.incognito"}
					onclick={armIncognito}
					aria-label={$t('chat.incognitoArm')}
					title={$t('chat.incognitoArm')}
				>
					<VenetianMask size={20} strokeWidth={1.8} aria-hidden="true" />
				</button>
			{:else}
				<span class="hbtn" aria-hidden="true"></span>
			{/if}
		</div>

		<div class="hide-on-desktop-lg">
			<button
				bind:this={triggerRef}
				class="btn-icon-bare mobile-user-trigger"
				onclick={toggleMobileMenu}
				aria-label={$t('header.openUserMenu')}
				title={$t('header.openUserMenu')}
				aria-expanded={mobileMenuOpen}
			>
				<span class="header-option-icon">
					<User size={20} strokeWidth={2} aria-hidden="true" />
				</span>
			</button>

			{#if mobileMenuOpen}
				<div
					bind:this={menuRef}
					use:portal
					class="header-menu z-menu overflow-hidden rounded-[0.75rem] border p-[5px]"
					style={`${menuPositionStyle} --header-menu-bg: ${menuBaseBackground};`}
				>
					<button
						class="header-option header-option-accent flex min-h-[38px] w-full items-center px-[3px] py-[3px] text-left text-sm font-sans text-text-primary transition-colors duration-150 focus-visible:outline-none cursor-pointer"
						onclick={handleNewConversation}
					>
						<span class="header-option-icon header-option-icon-accent">
						<Plus size={18} strokeWidth={2.1} aria-hidden="true" />
					</span>
						<span>{$t('header.newChat')}</span>
					</button>
					<button
						class="header-option flex min-h-[38px] w-full items-center px-[3px] py-[3px] text-left text-sm font-sans text-text-primary transition-colors duration-150 focus-visible:outline-none cursor-pointer"
						onclick={handleOpenSearch}
					>
						<span class="header-option-icon">
						<Search size={18} strokeWidth={2.1} aria-hidden="true" />
					</span>
						<span>{$t('header.search')}</span>
					</button>
					<button
						class="header-option flex min-h-[38px] w-full items-center px-[3px] py-[3px] text-left text-sm font-sans text-text-primary transition-colors duration-150 focus-visible:outline-none cursor-pointer"
						onclick={handleOpenKnowledge}
					>
						<span class="header-option-icon">
						<BookOpen size={18} strokeWidth={2.1} aria-hidden="true" />
					</span>
						<span>{$t('header.knowledgeBase')}</span>
					</button>
					<button
						class="header-option flex min-h-[38px] w-full items-center px-[3px] py-[3px] text-left text-sm font-sans text-text-primary transition-colors duration-150 focus-visible:outline-none cursor-pointer"
						onclick={handleOpenGuide}
					>
						<span class="header-option-icon">
							<CircleQuestionMark size={18} strokeWidth={2.1} aria-hidden="true" />
						</span>
						<span>{$t('guide.title')}</span>
					</button>
					<button
						class="header-option flex min-h-[38px] w-full items-center px-[3px] py-[3px] text-left text-sm font-sans text-text-primary transition-colors duration-150 focus-visible:outline-none cursor-pointer"
						onclick={() => {
							mobileMenuOpen = false;
							goto('/settings');
						}}
					>
						<span class="header-option-icon">
						<User size={18} strokeWidth={2.1} aria-hidden="true" />
					</span>
						<span>{$t('header.profileAndSettings')}</span>
					</button>
					<button
						class="header-option header-option-danger flex min-h-[38px] w-full items-center px-[3px] py-[3px] text-left text-sm font-sans text-text-primary transition-colors duration-150 focus-visible:outline-none cursor-pointer"
						data-testid="header-logout"
						onclick={requestLogout}
					>
						<span class="header-option-icon header-option-icon-danger">
						<LogOut size={18} strokeWidth={2.1} aria-hidden="true" />
					</span>
						<span>{$t('header.logout')}</span>
					</button>
				</div>
			{/if}
		</div>
	</div>
</header>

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
	/* Incognito, one-way (spec §2) — the phone header's own tint. Everything
	   else the stage-scoped variables touch (message bubbles, the composer)
	   lives inside the chat page's own .stage--incognito element; the header
	   is a layout-level sibling of that, so it carries its own copy of the
	   class when the route's conversation is incognito. */
	.header-bar.stage--incognito {
		border-bottom-style: dashed;
	}

	/* The phone incognito arm button — same 44px hit area as every other
	   header icon, drawn with the same bare-icon treatment. */
	.hbtn {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 44px;
		height: 44px;
	}

	.mobile-user-trigger {
		color: var(--accent);
	}

	.mobile-user-trigger:hover,
	.mobile-user-trigger:focus-visible {
		color: var(--accent-hover);
	}

	.header-menu {
		background: var(--header-menu-bg, var(--surface-elevated));
		border-color: color-mix(in srgb, var(--border-default) 76%, var(--surface-page) 24%);
		isolation: isolate;
		pointer-events: auto;
		box-shadow:
			0 14px 30px rgba(0, 0, 0, 0.14),
			0 1px 0 color-mix(in srgb, var(--border-default) 88%, transparent 12%);
	}

	:global(.dark) .header-menu {
		border-color: color-mix(in srgb, var(--border-default) 84%, transparent 16%);
		box-shadow:
			0 16px 32px rgba(0, 0, 0, 0.4),
			0 0 0 1px color-mix(in srgb, var(--border-default) 88%, transparent 12%);
	}

	.header-option {
		border: 0;
		border-radius: 0.75rem;
		background: var(--header-menu-bg);
		padding-inline: 0.65rem;
		gap: 0.8rem;
	}

	.header-option:hover,
	.header-option:focus-visible {
		background: color-mix(in srgb, var(--accent) 24%, transparent);
	}

	.header-option {
		min-height: max(var(--control-h), var(--hit));
	}

	.header-option-accent:hover,
	.header-option-accent:focus-visible {
		background: color-mix(in srgb, var(--accent) 28%, transparent);
	}

	.header-option-danger:hover,
	.header-option-danger:focus-visible {
		background: color-mix(in srgb, var(--danger) 14%, transparent);
	}

	.header-option-icon {
		margin-right: 7px;
		color: color-mix(in srgb, var(--surface-overlay) 45%, var(--text-primary) 55%);
	}

	.header-option-icon-accent {
		color: var(--accent);
	}

	.header-option-icon-danger {
		color: color-mix(in srgb, var(--surface-overlay) 45%, var(--text-primary) 55%);
	}

	:global(.dark) .header-option:hover,
	:global(.dark) .header-option:focus-visible {
		background: color-mix(in srgb, var(--accent) 30%, transparent);
	}

	:global(.dark) .header-option-accent:hover,
	:global(.dark) .header-option-accent:focus-visible {
		background: color-mix(in srgb, var(--accent) 30%, transparent);
	}

	:global(.dark) .header-option-danger:hover,
	:global(.dark) .header-option-danger:focus-visible {
		background: color-mix(in srgb, var(--danger) 22%, transparent);
	}

	:global(.dark) .header-option-icon,
	:global(.dark) .header-option-icon-danger {
		color: color-mix(in srgb, var(--surface-overlay) 62%, var(--text-primary) 38%);
	}

	:global(.dark) .header-option-icon-accent {
		color: var(--accent);
	}

	@media (min-width: 1024px) {
		.mobile-sidebar-toggle {
			display: none !important;
		}
	}

	@media (min-width: 1024px) {
		.hide-on-desktop-lg {
			display: none !important;
		}
	}

</style>
