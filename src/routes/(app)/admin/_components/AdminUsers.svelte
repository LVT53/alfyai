<script lang="ts">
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
import { onMount } from "svelte";
import { t } from "$lib/i18n";
import CreateUserModal from "../../settings/_components/CreateUserModal.svelte";
import SettingsAdminUsersPane from "../../settings/_components/SettingsAdminUsersPane.svelte";

let {
	currentUserId,
	modelNames,
	adminHasTwoStep,
	onCount,
	onUsers,
}: {
	currentUserId: string;
	modelNames: Record<string, string>;
	adminHasTwoStep: boolean;
	onCount: (count: number) => void;
	onUsers: (users: Awaited<ReturnType<typeof fetchAdminUsers>>) => void;
} = $props();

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
		onCount(nextUsers.length);
		onUsers(nextUsers);
		usersLoaded = true;
		syncSelectedUser(nextUsers, preferredId);
	} catch (error: unknown) {
		usersError = errorMessage(error, $t("admin.users.errors.load"));
	} finally {
		usersLoading = false;
	}
}

onMount(() => {
	void loadUsers();
});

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
