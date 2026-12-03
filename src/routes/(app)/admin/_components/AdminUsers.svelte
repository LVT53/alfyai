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
import {
	updateAdminUserExplicitPictureFilter,
	updateAdminUserOwnTracksUser,
} from "$lib/client/api/admin";
import { goto } from "$app/navigation";
import { onMount } from "svelte";
import { ApiError } from "$lib/client/api/http";
import { runUndoable } from "$lib/client/undoable";
import { showToast } from "$lib/stores/toast";
import { t } from "$lib/i18n";
import CreateUserModal from "../../settings/_components/CreateUserModal.svelte";
import SettingsAdminUsersPane from "../../settings/_components/SettingsAdminUsersPane.svelte";

let {
	active,
	currentUserId,
	modelNames,
	adminHasTwoStep,
	onCount,
	onUsers,
}: {
	active: boolean;
	currentUserId: string;
	modelNames: Record<string, string>;
	adminHasTwoStep: boolean;
	onCount: (count: number) => void;
	onUsers: (users: Awaited<ReturnType<typeof fetchAdminUsers>>) => void;
} = $props();

let adminUsers = $state<Awaited<ReturnType<typeof fetchAdminUsers>>>([]);
let pendingUserIds = $state<string[]>([]);
const visibleUsers = $derived(
	adminUsers.filter((user) => !pendingUserIds.includes(user.id)),
);
const pendingDeletes = new Map<string, () => void>();
let mounted = false;
let latestLoad = 0;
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

function closeCreateUserModal() {
	showCreateUserModal = false;
	createName = "";
	createEmail = "";
	createPassword = "";
	createRole = "user";
	showCreatePassword = false;
	createError = "";
}

function errorMessage(error: unknown, fallback: string): string {
	return error instanceof Error ? error.message : fallback;
}

async function loadUsers(force = false) {
	if (usersLoaded && !force) return;

	const load = ++latestLoad;
	usersLoading = true;
	usersError = "";
	try {
		const nextUsers = await fetchAdminUsers();
		if (!mounted || load !== latestLoad) return;
		adminUsers = nextUsers;
		publishUsers();
		usersLoaded = true;
		if (
			selectedUserId &&
			!nextUsers.some((user) => user.id === selectedUserId)
		) {
			selectedUserId = null;
		}
	} catch (error: unknown) {
		if (!mounted || load !== latestLoad || handleAccessLost(error)) return;
		usersError = errorMessage(error, $t("admin.users.errors.load"));
	} finally {
		if (load === latestLoad) usersLoading = false;
	}
}

function handleAccessLost(error: unknown): boolean {
	if (!(error instanceof ApiError) || error.status !== 403) return false;
	showToast({ type: "error", message: $t("admin.users.accessLost") });
	void goto("/settings", { replaceState: true, invalidateAll: true });
	return true;
}

onMount(() => {
	mounted = true;
	void loadUsers();
	return () => {
		mounted = false;
		for (const commit of pendingDeletes.values()) commit();
	};
});

function publishUsers() {
	onCount(visibleUsers.length);
	onUsers(visibleUsers);
}

$effect(() => {
	if (!active) {
		selectedUserId = null;
		closeCreateUserModal();
	}
});

async function refreshUsers() {
	await loadUsers(true);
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
		usersMessage = $t("admin.users.personAdded", { email: created.email });
		await refreshUsers();
	} catch (error: unknown) {
		if (!handleAccessLost(error))
			createError = errorMessage(error, $t("admin.users.errors.create"));
	} finally {
		createLoading = false;
	}
}

async function runUserAction(
	userId: string,
	action: () => Promise<unknown>,
	successMessage: string,
) {
	actionUserId = userId;
	usersMessage = "";
	usersError = "";
	try {
		await action();
		usersMessage = successMessage;
		await refreshUsers();
	} catch (error: unknown) {
		if (!handleAccessLost(error))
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

async function handleSetOwnTracksUser(
	userId: string,
	owntracksUser: string | null,
) {
	await runUserAction(
		userId,
		() => updateAdminUserOwnTracksUser(userId, owntracksUser),
		$t("admin.users.messages.owntracksUserSaved"),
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
		await refreshUsers();
	} catch (error) {
		if (!handleAccessLost(error))
			usersError = errorMessage(error, $t("admin.users.twoStepResetFailed"));
		throw error;
	} finally {
		actionUserId = null;
	}
}

function handleDeleteUser(userId: string) {
	const person = visibleUsers.find((user) => user.id === userId);
	if (
		!person ||
		userId === currentUserId ||
		(person.role === "admin" &&
			visibleUsers.filter((user) => user.role === "admin").length <= 1)
	)
		return;

	pendingUserIds = [...pendingUserIds, userId];
	usersError = "";
	usersMessage = "";
	publishUsers();

	function clearPending() {
		pendingDeletes.delete(userId);
		pendingUserIds = pendingUserIds.filter((id) => id !== userId);
		if (mounted) publishUsers();
	}

	const commit = runUndoable({
		message: $t("admin.users.removed"),
		commit: async ({ keepalive }) => {
			await deleteAdminUser(userId, { keepalive: keepalive || !mounted });
			adminUsers = adminUsers.filter((user) => user.id !== userId);
			clearPending();
			if (mounted) void refreshUsers();
		},
		onUndo: clearPending,
		onError: (error) => {
			clearPending();
			if (mounted && handleAccessLost(error)) return;
			showToast({ type: "error", message: $t("admin.users.errors.remove") });
			if (mounted) void refreshUsers();
		},
	});
	pendingDeletes.set(userId, commit);
}
</script>

	{#if active}
<SettingsAdminUsersPane
		{currentUserId}
		{modelNames}
		users={visibleUsers}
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
		onSetOwnTracksUser={handleSetOwnTracksUser}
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
{/if}
