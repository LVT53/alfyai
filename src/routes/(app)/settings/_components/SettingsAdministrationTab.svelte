<script lang="ts">
import type { ModelId } from "$lib/model-types";
import type { UserRole } from "$lib/server/services/auth-types";
import {
	createAdminUser,
	deleteAdminUser,
	fetchAdminUsers,
	resetAdminUserTwoStep,
	revokeAdminUserSessions,
	updateAdminUserRole,
} from "$lib/client/api/settings";
import { updateAdminUserExplicitPictureFilter } from "$lib/client/api/admin";
import { t } from "$lib/i18n";
import CreateUserModal from "./CreateUserModal.svelte";
import SettingsAdminCampaignsPane from "./SettingsAdminCampaignsPane.svelte";
import SettingsAdminSystemPane from "./SettingsAdminSystemPane.svelte";
import SettingsAdminUsersPane from "./SettingsAdminUsersPane.svelte";
import SettingsSystemAnalytics from "./SettingsSystemAnalytics.svelte";
import type { AnalyticsResponse } from "$lib/client/api/settings";

type AdminPane = "system" | "users" | "campaigns" | "analytics";

let {
	currentUserId,
	modelNames,
	availableModels = [],
	adminConfig = $bindable(),
	adminConfigSaved = $bindable({}),
	envDefaults = {},
	adminSaving = false,
	adminMessage = "",
	adminError = "",
	onSaveAdminConfig,
	// ADR-0043 slice 18c: system analytics re-homed under Administration.
	// Admin-only host — this whole tab only renders for admins.
	systemAnalyticsData = null,
	systemAnalyticsLoading = false,
	systemAnalyticsError = "",
	modelIcons = {},
	onRetrySystemAnalytics = undefined,
	selectedSystemMonth = null,
	onSystemMonthChange = undefined,
	systemAnalyticsUsers = [],
	excludedUserIds = [],
	onExcludedUsersChange = undefined,
	adminHasTwoStep = false,
}: {
	currentUserId: string;
	modelNames: Record<string, string>;
	availableModels?: Array<{
		id: ModelId;
		displayName: string;
		iconUrl?: string | null;
	}>;
	adminConfig: Record<string, string>;
	/** The last server-confirmed values; owned by the page so it outlives the
	 *  System pane, which this tab unmounts whenever the admin opens Users. */
	adminConfigSaved?: Record<string, string>;
	envDefaults?: Record<string, string>;
	adminSaving?: boolean;
	adminMessage?: string;
	adminError?: string;
	// Optional patch: the System pane sends only the keys it changed. An
	// explicit `false` result says the write did not land, so the System pane
	// keeps its edits pending rather than reporting them saved.
	onSaveAdminConfig: (patch?: Record<string, string>) => unknown;
	systemAnalyticsData?: AnalyticsResponse | null;
	systemAnalyticsLoading?: boolean;
	systemAnalyticsError?: string;
	modelIcons?: Record<string, string | null | undefined>;
	onRetrySystemAnalytics?: (() => void | Promise<void>) | undefined;
	selectedSystemMonth?: string | null;
	onSystemMonthChange?: ((month: string | null) => void) | undefined;
	systemAnalyticsUsers?: Array<{
		id: string;
		email: string;
		name: string | null;
	}>;
	excludedUserIds?: string[];
	onExcludedUsersChange?:
		| ((userIds: string[]) => Promise<void> | void)
		| undefined;
	/** Whether the ADMIN has a factor: the Users pane's reset asks for a code. */
	adminHasTwoStep?: boolean;
} = $props();

let activePane = $state<AdminPane>("system");
let adminUsers = $state(awaitedEmptyUsers());
let usersLoaded = $state(false);
let usersLoading = $state(false);
let usersError = $state("");
let usersMessage = $state("");
let selectedUserId = $state<string | null>(null);
let actionUserId = $state<string | null>(null);

let showCreateUserModal = $state(false);
let createName = $state("");
let createEmail = $state("");
let createPassword = $state("");
let createRole = $state<UserRole>("user");
let showCreatePassword = $state(false);
let createLoading = $state(false);
let createError = $state("");

function awaitedEmptyUsers() {
	return [] as Awaited<ReturnType<typeof fetchAdminUsers>>;
}

function closeCreateUserModal() {
	showCreateUserModal = false;
	createName = "";
	createEmail = "";
	createPassword = "";
	createRole = "user";
	showCreatePassword = false;
	createError = "";
}

function syncSelectedUser(
	nextUsers: Awaited<ReturnType<typeof fetchAdminUsers>>,
	preferredId = selectedUserId,
) {
	selectedUserId =
		(preferredId && nextUsers.some((user) => user.id === preferredId)
			? preferredId
			: null) ??
		nextUsers[0]?.id ??
		null;
}

function errorMessage(error: unknown, fallback: string): string {
	return error instanceof Error ? error.message : fallback;
}

async function loadUsers(
	force = false,
	preferredId: string | null = selectedUserId,
) {
	if (usersLoaded && !force) return;

	usersLoading = true;
	usersError = "";
	try {
		const nextUsers = await fetchAdminUsers();
		adminUsers = nextUsers;
		usersLoaded = true;
		syncSelectedUser(nextUsers, preferredId);
	} catch (error: unknown) {
		usersError = errorMessage(error, $t("admin.users.errors.load"));
	} finally {
		usersLoading = false;
	}
}

async function openPane(nextPane: AdminPane) {
	activePane = nextPane;
	if (nextPane === "users") {
		await loadUsers();
	}
}

async function refreshUsers(preferredId: string | null = selectedUserId) {
	await loadUsers(true, preferredId);
}

async function handleCreateUser() {
	createLoading = true;
	createError = "";
	usersMessage = "";
	usersError = "";
	try {
		const created = await createAdminUser({
			name: createName.trim() || null,
			email: createEmail,
			password: createPassword,
			role: createRole,
		});
		closeCreateUserModal();
		usersMessage = `Created ${created.email}.`;
		await refreshUsers(created.id);
	} catch (error: unknown) {
		createError = errorMessage(error, $t("admin.users.errors.create"));
	} finally {
		createLoading = false;
	}
}

async function runUserAction(
	userId: string,
	action: () => Promise<unknown>,
	successMessage: string,
	preferredId: string | null = userId,
) {
	actionUserId = userId;
	usersMessage = "";
	usersError = "";
	try {
		await action();
		usersMessage = successMessage;
		await refreshUsers(preferredId);
	} catch (error: unknown) {
		usersError = errorMessage(error, $t("admin.users.errors.action"));
	} finally {
		actionUserId = null;
	}
}

async function handlePromoteUser(userId: string) {
	await runUserAction(
		userId,
		() => updateAdminUserRole(userId, "admin"),
		$t("admin.users.messages.promoted"),
	);
}

async function handleDemoteUser(userId: string) {
	await runUserAction(
		userId,
		() => updateAdminUserRole(userId, "user"),
		$t("admin.users.messages.demoted"),
	);
}

async function handleRevokeSessions(userId: string) {
	await runUserAction(
		userId,
		() => revokeAdminUserSessions(userId),
		$t("admin.users.messages.sessionsRevoked"),
	);
}

async function handleSetExplicitPictureFilterExempt(
	userId: string,
	exempt: boolean,
) {
	await runUserAction(
		userId,
		() => updateAdminUserExplicitPictureFilter(userId, exempt),
		exempt
			? $t("admin.users.messages.pictureFilterExempted")
			: $t("admin.users.messages.pictureFilterRestored"),
	);
}

/**
 * The admin reset: the dialog keeps itself open on a refusal, so this throws
 * after recording the message rather than swallowing it like `runUserAction`.
 */
async function handleResetTwoStep(
	userId: string,
	input: { password: string; code?: string },
) {
	actionUserId = userId;
	usersMessage = "";
	usersError = "";
	try {
		await resetAdminUserTwoStep(userId, input);
		usersMessage = $t("admin.users.twoStepResetDone");
		await refreshUsers(userId);
	} catch (error) {
		usersError = errorMessage(error, $t("admin.users.twoStepResetFailed"));
		throw error;
	} finally {
		actionUserId = null;
	}
}

async function handleDeleteUser(userId: string) {
	await runUserAction(
		userId,
		() => deleteAdminUser(userId),
		$t("admin.users.messages.deleted"),
		selectedUserId === userId ? null : selectedUserId,
	);
}
</script>

<div class="mb-4 flex flex-wrap gap-1 rounded-lg border border-border bg-surface-overlay p-1">
	<button
		class="tab-btn flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150"
		class:tab-active={activePane === 'system'}
		onclick={() => openPane('system')}
	>
		{$t('settings_systemTab')}
	</button>
	<button
		class="tab-btn flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150"
		class:tab-active={activePane === 'users'}
		onclick={() => openPane('users')}
	>
		{$t('settings_usersTab')}
	</button>
		<button
			class="tab-btn flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150"
			class:tab-active={activePane === 'campaigns'}
			onclick={() => openPane('campaigns')}
		>
			{$t('settings_campaignsTab')}
		</button>
		<button
			class="tab-btn flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors duration-150"
			class:tab-active={activePane === 'analytics'}
			onclick={() => openPane('analytics')}
		>
			{$t('settings_systemAnalyticsTab')}
		</button>
</div>

{#if activePane === 'system'}
	<!-- Routing coverage is no longer a sibling card: it is a read-only -->
	<!-- diagnostic, so it lives on the System pane's Diagnostics page with -->
	<!-- tool health and the effective-config readout. -->
	<SettingsAdminSystemPane
		bind:adminConfig
		bind:adminConfigSaved
		{envDefaults}
		{availableModels}
		{adminSaving}
		{adminMessage}
		{adminError}
		{onSaveAdminConfig}
	/>
{:else if activePane === 'users'}
	<SettingsAdminUsersPane
		{currentUserId}
		{modelNames}
		users={adminUsers}
		{usersLoading}
		{usersError}
		{usersMessage}
		bind:selectedUserId
		{actionUserId}
		onReload={() => refreshUsers()}
		onOpenCreateUser={() => {
			createError = '';
			showCreateUserModal = true;
		}}
		onPromoteUser={handlePromoteUser}
		onDemoteUser={handleDemoteUser}
		onDeleteUser={handleDeleteUser}
		onRevokeSessions={handleRevokeSessions}
		onSetExplicitPictureFilterExempt={handleSetExplicitPictureFilterExempt}
		{adminHasTwoStep}
		onResetTwoStep={handleResetTwoStep}
	/>
{:else if activePane === 'campaigns'}
	<SettingsAdminCampaignsPane />
{:else if activePane === 'analytics'}
	<!-- ADR-0043 slice 18c: system-level analytics re-homed here from the -->
	<!-- former standalone Analytics tab. Admin-only (whole tab is admin-gated). -->
	<SettingsSystemAnalytics
		analyticsData={systemAnalyticsData}
		analyticsLoading={systemAnalyticsLoading}
		analyticsError={systemAnalyticsError}
		{modelNames}
		{modelIcons}
		onRetry={onRetrySystemAnalytics ?? (() => {})}
		selectedSystemMonth={selectedSystemMonth}
		onSystemMonthChange={onSystemMonthChange}
		allUsers={systemAnalyticsUsers}
		{excludedUserIds}
		onExcludedUsersChange={onExcludedUsersChange}
	/>
{/if}

{#if showCreateUserModal}
	<CreateUserModal
		bind:name={createName}
		bind:email={createEmail}
		bind:password={createPassword}
		bind:role={createRole}
		bind:showPassword={showCreatePassword}
		{createLoading}
		{createError}
		onConfirm={handleCreateUser}
		onCancel={closeCreateUserModal}
	/>
{/if}

<style>
	.tab-btn {
		color: var(--text-secondary);
		background: transparent;
		border: none;
		cursor: pointer;
	}

	.tab-btn:hover {
		color: var(--text-primary);
		background: var(--surface-elevated);
	}

	.tab-active {
		color: var(--text-primary) !important;
		background: var(--surface-page) !important;
		font-weight: 600;
		box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
	}
</style>
