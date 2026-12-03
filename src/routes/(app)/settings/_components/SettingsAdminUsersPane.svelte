<script lang="ts">
import {
	ChevronLeft,
	ChevronRight,
	Plus,
	RefreshCw,
	Search,
	Users,
} from "@lucide/svelte";
import { tick } from "svelte";
import ConfirmDialog from "$lib/components/ui/ConfirmDialog.svelte";
import SegmentedControl from "$lib/components/ui/SegmentedControl.svelte";
import { t } from "$lib/i18n";
import type { AdminManagedUserSummary } from "$lib/server/services/user-admin";
import ResetTwoStepDialog from "./users/ResetTwoStepDialog.svelte";
import UserDetailPanel from "./users/UserDetailPanel.svelte";
import UsersList from "./users/UsersList.svelte";
import {
	filterUsers,
	paginate,
	sortUsers,
	summarizeAccounts,
	userLabel,
	type UserRoleFilter,
} from "./users/users-table";

let {
	users = [],
	usersLoading = false,
	usersError = "",
	usersMessage = "",
	currentUserId,
	modelNames,
	selectedUserId = $bindable(null),
	actionUserId = null,
	adminHasTwoStep = false,
	onResetTwoStep,
	onReload,
	onOpenCreateUser,
	onPromoteUser,
	onDemoteUser,
	onDeleteUser,
	onRevokeSessions,
	onSetExplicitPictureFilterExempt,
	onSetOwnTracksUser,
}: {
	users?: AdminManagedUserSummary[];
	usersLoading?: boolean;
	usersError?: string;
	usersMessage?: string;
	currentUserId: string;
	modelNames: Record<string, string>;
	selectedUserId: string | null;
	actionUserId?: string | null;
	onReload: () => void | Promise<void>;
	onOpenCreateUser: () => void;
	onPromoteUser: (userId: string) => void | Promise<void>;
	onDemoteUser: (userId: string) => void | Promise<void>;
	onDeleteUser: (userId: string) => void | Promise<void>;
	onRevokeSessions: (userId: string) => void | Promise<void>;
	onSetExplicitPictureFilterExempt: (
		userId: string,
		exempt: boolean,
	) => void | Promise<void>;
	onSetOwnTracksUser: (
		userId: string,
		owntracksUser: string | null,
	) => void | Promise<void>;
	/** Whether the ADMIN has a factor: the reset dialog then asks for a code. */
	adminHasTwoStep?: boolean;
	onResetTwoStep: (
		userId: string,
		input: { password: string; code?: string },
	) => Promise<void>;
} = $props();

let search = $state("");
let searchField = $state<HTMLInputElement>();
let roleFilter = $state<UserRoleFilter>("all");
let page = $state(1);
let deleteCandidateId = $state<string | null>(null);
let promoteCandidateId = $state<string | null>(null);
let resetCandidateId = $state<string | null>(null);
let now = $state(Date.now());

const accounts = $derived(summarizeAccounts(users));
const pageResult = $derived(
	paginate(
		sortUsers(filterUsers(users, { search, role: roleFilter })),
		page,
		25,
	),
);
const selectedUser = $derived(users.find((user) => user.id === selectedUserId));
const deleteCandidate = $derived(
	users.find((user) => user.id === deleteCandidateId),
);
const resetCandidate = $derived(
	users.find((user) => user.id === resetCandidateId),
);
const promoteCandidate = $derived(
	users.find((user) => user.id === promoteCandidateId),
);
const covered = $derived(
	Boolean(deleteCandidate || resetCandidate || promoteCandidate),
);

async function reload() {
	await onReload();
	now = Date.now();
}

function confirmPromote() {
	const targetId = promoteCandidateId;
	promoteCandidateId = null;
	if (targetId) void onPromoteUser(targetId);
}

async function confirmDelete() {
	const targetId = deleteCandidateId;
	deleteCandidateId = null;
	if (!targetId) return;
	selectedUserId = null;
	void onDeleteUser(targetId);
	await tick();
	searchField?.focus();
}
</script>

<section data-testid="admin-users-pane" aria-labelledby="admin-users-title">
	<div class="flex flex-wrap items-start justify-between gap-3">
		<div class="min-w-0">
			<h2 id="admin-users-title" class="section-heading">{$t('admin.users')}</h2>
			<p class="text-sm text-text-muted">
				{$t('admin.users.accountSummary', { total: accounts.total, admins: accounts.admins, never: accounts.neverSignedIn })}
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<button type="button" class="btn-ghost" onclick={reload} disabled={usersLoading}>
				<RefreshCw size={16} aria-hidden="true" />
				{$t('admin.refresh')}
			</button>
			<button type="button" class="btn-primary" onclick={onOpenCreateUser}>
				<Plus size={16} aria-hidden="true" />
				{$t('admin.createUser')}
			</button>
		</div>
	</div>

	<div class="mt-4 mb-3 flex flex-wrap items-center gap-3">
		<div class="search min-w-0 flex-auto">
			<Search size={16} aria-hidden="true" />
			<input
				type="search"
				class="input--bare"
				bind:this={searchField}
				bind:value={search}
				oninput={() => (page = 1)}
				placeholder={$t('admin.searchByNameOrEmail')}
				aria-label={$t('admin.searchByNameOrEmail')}
			/>
		</div>
		<SegmentedControl
			items={[
				{ id: 'all', label: $t('admin.users.filterEveryone') },
				{ id: 'admin', label: $t('admin.users.filterAdmins') },
			]}
			value={roleFilter}
			ariaLabel={$t('admin.users.filterLabel')}
			onChange={(role) => {
				roleFilter = role;
				page = 1;
			}}
		/>
	</div>

	{#if !selectedUser && (usersMessage || usersError)}
		<p class="mb-3 text-sm" class:text-danger={Boolean(usersError)} role={usersError ? 'alert' : 'status'}>
			{usersError || usersMessage}
		</p>
	{/if}

	<div class="card card--flush" data-kit>
		{#if usersLoading && users.length === 0}
			<p class="empty empty--compact" data-kit role="status">{$t('admin.loadingUsers')}</p>
		{:else if pageResult.total === 0}
			{#if !usersError}
				<div class="empty empty--compact" data-kit>
					<Users size={20} aria-hidden="true" />
					<p class="empty-title">{$t('admin.noUsersMatch')}</p>
					<p class="empty-text">{$t(users.length ? 'admin.users.searchEmptyHint' : 'admin.users.emptyHint')}</p>
				</div>
			{/if}
		{:else}
			<UsersList users={pageResult.rows} {currentUserId} {now} onSelect={(id) => (selectedUserId = id)} />
		{/if}
	</div>

	{#if pageResult.pageCount > 1}
		<div class="mt-3 flex flex-wrap items-center gap-2">
			<button type="button" class="btn-secondary btn-sm" disabled={pageResult.page <= 1} onclick={() => (page = pageResult.page - 1)}>
				<ChevronLeft size={14} aria-hidden="true" />
				{$t('admin.users.previousPage')}
			</button>
			<span class="text-sm text-text-muted" aria-live="polite">
				{$t('admin.users.pageOf', { page: pageResult.page, pageCount: pageResult.pageCount })}
			</span>
			<button type="button" class="btn-secondary btn-sm" disabled={pageResult.page >= pageResult.pageCount} onclick={() => (page = pageResult.page + 1)}>
				{$t('admin.users.nextPage')}
				<ChevronRight size={14} aria-hidden="true" />
			</button>
		</div>
	{/if}
</section>

{#if selectedUser}
	{#key selectedUser.id}
	<UserDetailPanel
		user={selectedUser}
		{currentUserId}
		{modelNames}
		{actionUserId}
		message={usersMessage}
		error={usersError}
		{covered}
		lastAdmin={selectedUser.role === 'admin' && accounts.admins <= 1}
		onClose={() => (selectedUserId = null)}
		onPromote={(userId) => (promoteCandidateId = userId)}
		onDemote={(userId) => void onDemoteUser(userId)}
		onRevokeSessions={(userId) => void onRevokeSessions(userId)}
		onResetTwoStep={(userId) => (resetCandidateId = userId)}
		onSetExplicitPictureFilterExempt={(userId, exempt) =>
			void onSetExplicitPictureFilterExempt(userId, exempt)}
		onSetOwnTracksUser={(userId, owntracksUser) => void onSetOwnTracksUser(userId, owntracksUser)}
		onDelete={(userId) => (deleteCandidateId = userId)}
	/>
	{/key}
{/if}

{#if promoteCandidate}
	<ConfirmDialog
		title={$t('admin.users.promoteTitle', { name: userLabel(promoteCandidate) })}
		message={$t('admin.users.promoteMessage', { name: userLabel(promoteCandidate) })}
		confirmText={$t('admin.promoteToAdmin')}
		onCancel={() => (promoteCandidateId = null)}
		onConfirm={confirmPromote}
	/>
{/if}

{#if resetCandidate}
	<ResetTwoStepDialog
		userName={userLabel(resetCandidate)}
		{adminHasTwoStep}
		onClose={() => (resetCandidateId = null)}
		onConfirm={(input) => onResetTwoStep(resetCandidate.id, input)}
	/>
{/if}

{#if deleteCandidate}
	<ConfirmDialog
		title={$t('admin.users.removeTitle', { name: userLabel(deleteCandidate) })}
		message={$t('admin.users.removeMessage')}
		confirmText={$t('admin.users.removePerson')}
		confirmVariant="danger"
		initialFocus="cancel"
		onCancel={() => (deleteCandidateId = null)}
		onConfirm={confirmDelete}
	/>
{/if}
