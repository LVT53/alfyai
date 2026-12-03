<script lang="ts">
import { goto } from "$app/navigation";
import { page } from "$app/state";
import {
	Check,
	ChevronDown,
	ChevronRight,
	Folder,
	Menu as MenuIcon,
	Pencil,
	Pin,
	PinOff,
	Trash2,
	VenetianMask,
	X,
} from "@lucide/svelte";
import { tick } from "svelte";
import LogoMark from "$lib/components/chat/LogoMark.svelte";
import { startNewChat } from "$lib/client/new-chat";
import ConversationTitleText from "$lib/components/chat/ConversationTitleText.svelte";
import ConfirmDialog from "$lib/components/ui/ConfirmDialog.svelte";
import Menu from "$lib/components/ui/Menu.svelte";
import { t } from "$lib/i18n";
import {
	conversationDisplayTitle,
	isUntitledConversationTitle,
} from "$lib/shared/conversation-title";
import {
	deleteConversationById,
	moveConversationToProject,
	renameConversation,
	runConversationAction,
	toggleConversationSidebarPin,
} from "$lib/stores/conversations";
import {
	currentConversationId,
	landingIncognitoArmed,
	landingIncognitoArmVisible,
	sidebarOpen,
} from "$lib/stores/ui";

let {
	conversationId = null,
	conversationTitle = null,
	conversationIsIncognito = false,
	pinned = false,
	projectId = null,
	projectName = null,
	projects = [],
}: {
	conversationId?: string | null;
	conversationTitle?: string | null;
	conversationIsIncognito?: boolean;
	pinned?: boolean;
	projectId?: string | null;
	projectName?: string | null;
	projects?: ReadonlyArray<{ id: string; name: string }>;
} = $props();

let titleTrigger = $state<HTMLButtonElement>();
let moveTrigger = $state<HTMLButtonElement>();
let titleInput = $state<HTMLInputElement>();
let menuOpen = $state(false);
let moveOpen = $state(false);
let renaming = $state(false);
let renameDraft = $state("");
let deleteOpen = $state(false);
const titleDescriptionId = $props.id();
const displayTitle = $derived(
	conversationDisplayTitle(conversationTitle, $t("chat.untitledConversation")),
);

async function startIncognitoChat() {
	await startNewChat((href) => goto(href));
	// Home drains the New chat reset when it mounts before the new draft is armed.
	await tick();
	if (page.url.pathname === "/") landingIncognitoArmed.set(true);
}

function closeMenu() {
	moveOpen = false;
	menuOpen = false;
	titleTrigger?.focus({ preventScroll: true });
}

async function startRename() {
	closeMenu();
	renameDraft = isUntitledConversationTitle(conversationTitle)
		? ""
		: (conversationTitle ?? "");
	renaming = true;
	await tick();
	titleInput?.focus();
	titleInput?.select();
}

async function finishRename() {
	renaming = false;
	await tick();
	titleTrigger?.focus({ preventScroll: true });
}

function saveRename(event: SubmitEvent) {
	event.preventDefault();
	const id = conversationId;
	const title = renameDraft.trim();
	if (!id || !title) return;
	void finishRename();
	if (title !== conversationTitle) {
		void runConversationAction("sidebar.failedRenameConversation", () =>
			renameConversation(id, title),
		);
	}
}

function move(destination: string | null) {
	const id = conversationId;
	closeMenu();
	if (!id || destination === projectId) return;
	void runConversationAction("sidebar.failedMoveConversation", () =>
		moveConversationToProject(id, destination),
	);
}

function togglePin() {
	const id = conversationId;
	const nextPinned = !pinned;
	closeMenu();
	if (!id) return;
	void runConversationAction("sidebar.failedUpdateConversationPin", () =>
		toggleConversationSidebarPin(id, nextPinned),
	);
}

function confirmDelete() {
	const id = conversationId;
	deleteOpen = false;
	if (!id) return;
	void runConversationAction("sidebar.failedDeleteConversation", async () => {
		await deleteConversationById(id);
		if (page.url.pathname === `/chat/${id}`) {
			currentConversationId.set(null);
			await goto("/");
		}
	});
}
</script>

<header
	data-toast-avoid
	class="header-bar z-10 box-border w-full flex-none border-b border-border bg-surface-page lg:hidden"
	class:stage--incognito={conversationIsIncognito}
>
	{#if renaming}
		<form class="header-grid" onsubmit={saveRename}>
			<button type="button" class="btn-icon-bare btn-icon--touch" aria-label={$t('common.cancel')} onclick={finishRename}>
				<X size={20} aria-hidden="true" />
			</button>
			<input
				class="input min-w-0 w-full"
				bind:this={titleInput}
				bind:value={renameDraft}
				aria-label={$t('sidebar.rename')}
				placeholder={$t('chat.untitledConversation')}
				onkeydown={(event) => {
					if (event.key === 'Escape') {
						event.preventDefault();
						void finishRename();
					}
				}}
			/>
			<button type="submit" class="btn-icon-bare btn-icon--touch" aria-label={$t('common.save')} disabled={!renameDraft.trim()}>
				<Check size={20} aria-hidden="true" />
			</button>
		</form>
	{:else}
		<div class="header-grid">
			<button type="button" class="btn-icon-bare btn-icon--touch mobile-sidebar-toggle" onclick={() => sidebarOpen.update((open) => !open)}
				aria-label={$t('header.toggleSidebar')} aria-controls="app-sidebar" aria-expanded={$sidebarOpen}>
				<MenuIcon size={24} strokeWidth={2} aria-hidden="true" />
			</button>

			{#if conversationId}
				<button type="button" class="header-title" bind:this={titleTrigger}
					aria-label={$t('header.chatMenu')}
					aria-describedby={titleDescriptionId}
					aria-haspopup="menu" aria-expanded={menuOpen}
					onclick={() => (menuOpen ? closeMenu() : (menuOpen = true))}>
					<span class="sr-only" id={titleDescriptionId}>
						{projectName ? `${projectName} · ${displayTitle}` : displayTitle}
						{conversationIsIncognito ? $t('sidebar.incognitoMark') : ''}
					</span>
					{#if projectName}
						<span class="header-project truncate" title={projectName}>{projectName}</span>
					{/if}
					<span class="header-title-line">
						{#if conversationIsIncognito}
							<VenetianMask size={16} strokeWidth={1.8} class="text-text-muted"
								aria-label={$t('sidebar.incognitoMark')} />
						{/if}
						<span class="col-start-2 truncate" title={displayTitle} aria-live="polite">
							<ConversationTitleText title={conversationTitle ?? ''} />
						</span>
						<ChevronDown size={14} strokeWidth={2.2} class="text-icon-muted" aria-hidden="true" />
					</span>
				</button>
			{:else if page.url.pathname === "/"}
				<span class="col-start-2 justify-self-center" data-testid="mobile-home-mark"><LogoMark size={24} /></span>
			{/if}

			{#if conversationId}
				<button type="button" class="btn-icon-bare btn-icon--touch col-start-3"
					onclick={startIncognitoChat}
					aria-label={$t('header.newIncognitoChat')} title={$t('header.newIncognitoChat')}>
					<VenetianMask size={20} strokeWidth={1.8} aria-hidden="true" />
				</button>
			{:else if page.status < 400 && $landingIncognitoArmVisible}
				<button type="button" class="btn-icon-bare btn-icon--touch col-start-3"
					data-testid="incognito-arm-phone"
					onclick={() => landingIncognitoArmed.update((armed) => !armed)}
					class:header-incognito-armed={$landingIncognitoArmed}
					aria-pressed={$landingIncognitoArmed}
					aria-label={$t('chat.incognitoChip')} title={$t('chat.incognitoChip')}>
					<VenetianMask size={20} strokeWidth={1.8} aria-hidden="true" />
				</button>
			{/if}
		</div>
	{/if}
</header>

<Menu open={menuOpen} trigger={titleTrigger} label={$t('header.chatMenu')} onClose={closeMenu} covered={moveOpen}>
	<div class="menu-label truncate" title={displayTitle}>{displayTitle}</div>
	<button type="button" class="menu-item" role="menuitem" onclick={startRename}>
		<Pencil size={16} aria-hidden="true" />
		<span class="menu-text">{$t('sidebar.rename')}</span>
	</button>
	{#if projects.length || projectId}
		<button type="button" class="menu-item" role="menuitem" bind:this={moveTrigger}
			aria-haspopup="menu" aria-expanded={moveOpen} onclick={() => (moveOpen = true)}
			onkeydown={(event) => {
				if (event.key === 'ArrowRight') {
					event.preventDefault();
					moveOpen = true;
				}
			}}>
			<Folder size={16} aria-hidden="true" />
			<span class="menu-text">{$t('sidebar.moveToProject')}</span>
			<ChevronRight size={14} class="ml-auto" aria-hidden="true" />
		</button>
	{/if}
	<button type="button" class="menu-item" role="menuitem" onclick={togglePin}>
		{#if pinned}<PinOff size={16} aria-hidden="true" />{:else}<Pin size={16} aria-hidden="true" />{/if}
		<span class="menu-text">{pinned ? $t('sidebar.unpinFromSidebar') : $t('sidebar.pinToSidebar')}</span>
	</button>
	<div class="menu-sep" role="separator"></div>
	<button type="button" class="menu-item menu-item--danger" role="menuitem"
		onclick={() => { closeMenu(); deleteOpen = true; }}>
		<Trash2 size={16} aria-hidden="true" />
		<span class="menu-text">{$t('sidebar.delete')}</span>
	</button>
</Menu>

<Menu open={menuOpen && moveOpen} trigger={moveTrigger} label={$t('sidebar.moveToProject')}
	onClose={() => (moveOpen = false)} onCloseBranch={closeMenu} side="right" parentMenu>
	{#each projects as project (project.id)}
		<button type="button" class="menu-item" role="menuitemradio" aria-checked={project.id === projectId}
			onclick={() => move(project.id)}>
			<Folder size={16} aria-hidden="true" />
			<span class="menu-text" title={project.name}>{project.name}</span>
			{#if project.id === projectId}<Check size={14} class="ml-auto text-accent" aria-hidden="true" />{/if}
		</button>
	{/each}
	{#if projectId}
		<div class="menu-sep" role="separator"></div>
		<button type="button" class="menu-item" role="menuitem" onclick={() => move(null)}>
			<X size={16} aria-hidden="true" />
			<span class="menu-text">{$t('sidebar.removeFromProject')}</span>
		</button>
	{/if}
</Menu>

{#if deleteOpen}
	<ConfirmDialog title={$t('sidebar.deleteConversationTitle')} message={$t('sidebar.deleteConversationMessage')}
		confirmText={$t('common.delete')} confirmVariant="danger" initialFocus="cancel"
		onConfirm={confirmDelete}
		onCancel={() => { deleteOpen = false; titleTrigger?.focus({ preventScroll: true }); }} />
{/if}

<style>


	.header-grid {
		display: grid;
		grid-template-columns: 44px minmax(0, 1fr) 44px;
		align-items: center;
		height: 100%;
		padding-inline: max(8px, env(safe-area-inset-left), env(safe-area-inset-right));
		gap: 8px;
	}

	.header-bar {
		height: calc(60px + env(safe-area-inset-top));
		padding-top: env(safe-area-inset-top);
	}

	.header-bar.stage--incognito {
		border-bottom-style: dashed;
	}

	.header-incognito-armed { color: var(--accent-text); }

	.header-title {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		justify-self: center;
		max-width: 100%;
		min-height: 44px;
		padding-inline: 8px;
		gap: 2px;
		border-radius: var(--radius-md);
		color: var(--text-primary);
		cursor: pointer;
		transition: background-color var(--duration-micro) var(--ease-out);
	}

	.header-title:hover {
		background: var(--surface-hover);
	}

	.header-title:focus-visible {
		outline: 2px solid var(--focus-ring);
		outline-offset: 2px;
	}

	.header-project {
		max-width: 100%;
		color: var(--text-muted);
		font-size: 0.6875rem;
		line-height: 0.8125rem;
	}

	.header-title-line {
		display: grid;
		grid-template-columns: 16px minmax(0, 1fr) 16px;
		align-items: center;
		justify-items: center;
		gap: 4px;
		max-width: 100%;
		font-size: 0.9375rem;
		font-weight: 500;
		line-height: 1.25rem;
	}

	.header-title-line > span {
		max-width: 100%;
	}
</style>
