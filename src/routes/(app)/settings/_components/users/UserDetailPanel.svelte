<script lang="ts">
import {
	Check,
	ShieldOff,
	Trash2,
	TriangleAlert,
	UserPlus,
	Users,
} from "@lucide/svelte";
import { untrack } from "svelte";
import { fade } from "svelte/transition";
import DialogShell from "$lib/components/ui/DialogShell.svelte";
import { isOwnTracksName } from "$lib/shared/owntracks";
import { uiLanguage } from "$lib/stores/settings";
import { t } from "$lib/i18n";
import type { AdminManagedUserSummary } from "$lib/server/services/user-admin";
import { reducedMotionAware } from "$lib/utils/motion";
import {
	describeLastActive,
	formatCount,
	userInitials,
	userLabel,
} from "./users-table";

const toastFade = reducedMotionAware(fade);

let {
	user,
	currentUserId,
	modelNames,
	actionUserId = null,
	message = "",
	error = "",
	covered = false,
	lastAdmin = false,
	onClose,
	onPromote,
	onDemote,
	onRevokeSessions,
	onResetTwoStep,
	onSetExplicitPictureFilterExempt,
	onSetOwnTracksUser,
	onDelete,
}: {
	user: AdminManagedUserSummary;
	currentUserId: string;
	modelNames: Record<string, string>;
	actionUserId?: string | null;
	message?: string;
	error?: string;
	covered?: boolean;
	lastAdmin?: boolean;
	onClose: () => void;
	onPromote: (userId: string) => void;
	onDemote: (userId: string) => void;
	onRevokeSessions: (userId: string) => void;
	/** Opens the reset dialog; never offered on the admin's own account. */
	onResetTwoStep: (userId: string) => void;
	/** Exempts the person from the explicit-picture filter (true) or filters them again (false); offered on the admin's own account too. */
	onSetExplicitPictureFilterExempt: (userId: string, exempt: boolean) => void;
	onSetOwnTracksUser: (userId: string, owntracksUser: string | null) => void;
	onDelete: (userId: string) => void;
} = $props();

let owntracksUser = $state(untrack(() => user.owntracksUser ?? ""));
const owntracksName = $derived(owntracksUser.trim());
const owntracksInputInvalid = $derived(owntracksName !== "" && !isOwnTracksName(owntracksName));

const TOAST_TIMEOUT_MS = 8000;

let toastVisible = $state(false);

// Results belong next to the button that produced them, and they clear
// themselves — the old screen printed them in the left rail and kept them
// forever.
$effect(() => {
	const hasToast = Boolean(message || error);
	toastVisible = hasToast;
	if (!hasToast) return;
	const timer = setTimeout(() => {
		toastVisible = false;
	}, TOAST_TIMEOUT_MS);
	return () => clearTimeout(timer);
});

const isSelf = $derived(user.id === currentUserId);
const busy = $derived(actionUserId !== null);
const removeReason = $derived(
	isSelf
		? $t("admin.users.cantRemoveSelf")
		: lastAdmin
			? $t("admin.users.cantRemoveLastAdmin")
			: "",
);

function modelDisplayName(model: string | null | undefined): string {
	if (!model) return "—";
	return modelNames[model] ?? model;
}

function formatDate(timestamp: number | null | undefined): string {
	if (timestamp == null || !Number.isFinite(timestamp)) return "—";
	return new Intl.DateTimeFormat($uiLanguage, { dateStyle: "medium" }).format(
		new Date(timestamp),
	);
}

function formatDateTime(timestamp: number | null | undefined): string {
	if (timestamp == null || !Number.isFinite(timestamp)) {
		return $t("admin.users.lastActive.never");
	}
	const descriptor = describeLastActive(timestamp);
	if (descriptor.kind === "now") return $t("admin.users.lastActive.now");
	if (descriptor.kind === "minutes") {
		return $t("admin.users.lastActive.minutes", { count: descriptor.value });
	}
	if (descriptor.kind === "hours") {
		return $t("admin.users.lastActive.hours", { count: descriptor.value });
	}
	return new Intl.DateTimeFormat($uiLanguage, {
		dateStyle: "medium",
		timeStyle: "short",
	}).format(new Date(timestamp));
}
</script>

<DialogShell
	title={userLabel(user)}
	onClose={onClose}
	phonePresentation="sheet"
	scrollPanel
	maxWidthClass="max-w-[38rem]"
	titleVisuallyHidden
	{covered}
>
	<div data-testid="admin-user-detail">
		<div class="detail-head">
			<span class="avatar avatar--lg" data-kit aria-hidden="true">{userInitials(user)}</span>
			<div class="min-w-0 flex-1">
				<h3 class="detail-name">{userLabel(user)}</h3>
				<p class="detail-email">{user.email}</p>
			</div>
			<span class="chip chip--sm">
				{user.role === 'admin' ? $t('admin.admin') : $t('admin.user')}
			</span>
		</div>


		{#if toastVisible && (message || error)}
			<div
				class="toast"
				class:toast-error={Boolean(error)}
				role={error ? 'alert' : 'status'}
				transition:toastFade={{ duration: 150 }}
			>
				<span class="toast-icon">
					{#if error}
						<TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
					{:else}
						<Check size={14} strokeWidth={2} aria-hidden="true" />
					{/if}
				</span>
				<span>{error || message}</span>
			</div>
		{/if}

		<div class="stat-grid">
			<div class="stat-card">
				<div class="stat-value">{formatCount(user.messageCount, $uiLanguage)}</div>
				<div class="stat-label">{$t('admin.messages')}</div>
			</div>
			<div class="stat-card">
				<div class="stat-value">{formatCount(user.conversationCount, $uiLanguage)}</div>
				<div class="stat-label">{$t('admin.conversations')}</div>
			</div>
		</div>

		<div class="rule"></div>

		<dl class="meta-list">
			<div class="meta-row">
				<dt>{$t('admin.favoriteModel')}</dt>
				<dd class="meta-strong">{modelDisplayName(user.favoriteModel)}</dd>
			</div>
			<div class="meta-row">
				<dt>{$t('admin.joined')}</dt>
				<dd>{formatDate(user.createdAt)}</dd>
			</div>
			<div class="meta-row">
				<dt>{$t('admin.lastActive')}</dt>
				<dd data-testid="admin-user-last-active">{formatDateTime(user.lastActiveAt)}</dd>
			</div>
			<div class="meta-row">
				<dt>{$t('admin.users.twoStepSignIn')}</dt>
				<dd data-testid="admin-user-two-step-detail">
					{#if user.twoStepEnabled}
						{$t('admin.users.twoStepOnSince', {
							date: formatDate(user.twoStepSince),
							count: user.backupCodesLeft,
						})}
					{:else}
						{$t('admin.users.twoStepOffDetail')}
					{/if}
				</dd>
			</div>
			<div class="meta-row">
				<dt>{$t('admin.users.pictureFilter')}</dt>
				<dd class="sessions-cell" data-testid="admin-user-picture-filter">
					<span>
						{user.explicitPictureFilterExempt
							? $t('admin.users.pictureFilterExempt')
							: $t('admin.users.pictureFilterOn')}
					</span>
					<button
						type="button"
						class="btn-secondary btn-sm"
						disabled={busy}
						onclick={() =>
							onSetExplicitPictureFilterExempt(user.id, !user.explicitPictureFilterExempt)}
					>
						{busy
							? $t('admin.working')
							: user.explicitPictureFilterExempt
								? $t('admin.users.pictureFilterRestoreAction')
								: $t('admin.users.pictureFilterExemptAction')}
					</button>
				</dd>
			</div>
			<div class="meta-row">
				<dt><label for="admin-user-owntracks">{$t('admin.users.owntracksUser')}</label></dt>
				<dd>
					<form
						class="sessions-cell"
						onsubmit={(event) => {
							event.preventDefault();
							if (!busy && !owntracksInputInvalid && owntracksName !== (user.owntracksUser ?? "")) {
								onSetOwnTracksUser(user.id, owntracksName || null);
							}
						}}
					>
						<input
							id="admin-user-owntracks"
							class="input min-w-0"
							aria-describedby="admin-user-owntracks-help"
							bind:value={owntracksUser}
							disabled={busy}
							maxlength={255}
							autocomplete="off"
							spellcheck={false}
						/>
						<button
							type="submit"
							class="btn-secondary btn-sm"
							disabled={busy || owntracksInputInvalid || owntracksName === (user.owntracksUser ?? "")}
						>{$t('common.save')}</button>
					</form>
					<p class="text-xs text-text-muted mt-1" id="admin-user-owntracks-help">{$t(owntracksInputInvalid ? 'admin.users.owntracksUserInvalid' : 'admin.users.owntracksUserHelp')}</p>
				</dd>
			</div>
			<div class="meta-row">
				<dt>{$t('admin.activeSessions')}</dt>
				<dd class="sessions-cell">
					<span>{formatCount(user.activeSessionCount, $uiLanguage)}</span>
					<button
						type="button"
						class="btn-secondary btn-sm"
						disabled={busy || isSelf}
						onclick={() => onRevokeSessions(user.id)}
					>
						{busy ? $t('admin.working') : $t('admin.revokeSessions')}
					</button>
				</dd>
			</div>
		</dl>

		<div class="rule"></div>

		<p class="eyebrow">{$t('admin.users.actions')}</p>
		<div class="action-stack">
			{#if user.role === 'admin'}
				<button
					type="button"
					class="btn-secondary w-full justify-center gap-1.5"
					disabled={busy || isSelf || lastAdmin}
					onclick={() => onDemote(user.id)}
				>
					<Users size={14} strokeWidth={2} aria-hidden="true" />
					{busy ? $t('common.saving') : $t('admin.demoteToUser')}
				</button>
			{:else}
				<button
					type="button"
					class="btn-secondary w-full justify-center gap-1.5"
					disabled={busy || isSelf}
					onclick={() => onPromote(user.id)}
				>
					<UserPlus size={14} strokeWidth={2} aria-hidden="true" />
					{busy ? $t('common.saving') : $t('admin.promoteToAdmin')}
				</button>
			{/if}
			{#if user.twoStepEnabled && !isSelf}
				<button
					type="button"
					class="btn-secondary w-full justify-center gap-1.5"
					disabled={busy}
					onclick={() => onResetTwoStep(user.id)}
				>
					<ShieldOff size={14} strokeWidth={2} aria-hidden="true" />
					{$t('admin.users.twoStepResetAction')}
				</button>
			{/if}
		</div>
		{#if removeReason}
			<p id="admin-remove-reason" class="mt-3 text-xs text-text-muted">{removeReason}</p>
		{/if}
	</div>
	{#snippet footer()}
		<button
			type="button"
			class="btn-danger"
			disabled={busy || Boolean(removeReason)}
			aria-describedby={removeReason ? 'admin-remove-reason' : undefined}
			onclick={() => onDelete(user.id)}
		>
			<Trash2 size={16} aria-hidden="true" />
			{$t('admin.users.removePerson')}
		</button>
		<button type="button" class="btn-primary" onclick={onClose}>{$t('common.close')}</button>
	{/snippet}
</DialogShell>

<style>

	.detail-head {
		display: flex;
		align-items: flex-start;
		gap: 0.7rem;
	}


	.detail-name {
		font-size: 1rem;
		font-weight: 600;
		color: var(--text-primary);
		overflow-wrap: anywhere;
	}

	.detail-email {
		margin-top: 2px;
		font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
		font-size: var(--text-2xs);
		color: var(--text-muted);
		overflow-wrap: anywhere;
	}


	.toast {
		display: flex;
		align-items: flex-start;
		gap: 0.5rem;
		margin-top: 0.875rem;
		padding: 0.55rem 0.75rem;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-default);
		background: var(--surface-page);
		box-shadow: var(--shadow-lg);
		font-size: var(--text-xs);
		line-height: 1.5;
		color: var(--text-primary);
	}

	.toast-icon {
		flex-shrink: 0;
		margin-top: 1px;
		color: var(--success);
		display: inline-flex;
	}

	.toast-error .toast-icon {
		color: var(--danger);
	}




	.stat-grid {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.625rem;
		margin-top: 0.625rem;
	}

	.rule {
		height: 1px;
		background: var(--border-subtle);
		margin: 0.875rem 0;
	}

	.meta-list {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
	}

	.meta-row {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		font-size: var(--text-2xs);
	}

	.meta-row dt {
		flex: 1 1 auto;
		min-width: 0;
		color: var(--text-muted);
	}

	.meta-row dd {
		color: var(--text-primary);
		text-align: right;
		overflow-wrap: anywhere;
	}

	.meta-strong {
		font-weight: 500;
	}

	.sessions-cell {
		display: inline-flex;
		align-items: center;
		gap: 0.375rem;
		flex-wrap: wrap;
		justify-content: flex-end;
	}





	.eyebrow {
		font-size: 0.625rem;
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--text-muted);
		margin-bottom: 0.5rem;
	}

	.action-stack {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
	}





</style>
