<script lang="ts">
import { invalidate, pushState } from "$app/navigation";
import { page } from "$app/state";
import { ChevronLeft, Megaphone, Users } from "@lucide/svelte";
import { onMount, untrack } from "svelte";
import { ApiError } from "$lib/client/api/http";
import { provideFieldRefusals } from "../settings/_components/system/field-refusals";
import { updateAdminConfig } from "$lib/client/api/admin";
import {
	fetchAdminUsers,
	fetchAnalytics,
	type AnalyticsResponse,
} from "$lib/client/api/settings";
import SectionIndex from "$lib/components/ui/SectionIndex.svelte";
import SectionLayout from "$lib/components/ui/SectionLayout.svelte";
import type { SectionIndexItem } from "$lib/components/ui/section-index";
import { t } from "$lib/i18n";
import { currentAnalyticsMonth } from "$lib/stores/analytics-period";
import { MEMORY_TROUBLE_WORDS } from "$lib/client/degraded-capabilities";
import {
	checkMemoryAttention,
	memoryTroubles,
} from "$lib/stores/memory-attention";
import SettingsAdminSystemPane from "../settings/_components/SettingsAdminSystemPane.svelte";
import SettingsAdminCampaignsPane from "../settings/_components/SettingsAdminCampaignsPane.svelte";
import SettingsSystemAnalytics, {
	type SystemTab,
} from "../settings/_components/SettingsSystemAnalytics.svelte";
import {
	SYSTEM_PAGE_IDS,
	SYSTEM_PAGE_LABEL_KEY,
	type SystemPageId,
} from "../settings/_components/system/pages";
import AdminUsers from "./_components/AdminUsers.svelte";
import type { PageProps } from "./$types";

let { data }: PageProps = $props();

const analyticsPages = [
	{ id: "overview", tab: "overview", label: "analytics.overview" },
	{ id: "by-model", tab: "byModel", label: "analytics.usageByModel" },
	{ id: "tools", tab: "toolsLatency", label: "analytics.toolsAndLatency" },
	{ id: "parallel", tab: "parallel", label: "analytics.parallelApi" },
	{ id: "by-user", tab: "byUser", label: "analytics.byUser" },
] as const;

function systemAnchor(id: SystemPageId): string {
	return id === "aiTasks" ? "ai-tasks" : id;
}

let current = $state("general");
let usersMounted = $state(false);
$effect(() => {
	if (current === "users") usersMounted = true;
});
let scrollRoot = $state<HTMLDivElement>();
let columnEl = $state<HTMLDivElement>();
let userCount = $state(untrack(() => data.userCount));
let dirtyByPage = $state<Partial<Record<SystemPageId, number>>>({});
const systemPage = $derived(
	SYSTEM_PAGE_IDS.find((id) => systemAnchor(id) === current),
);
const analyticsTab: SystemTab | undefined = $derived(
	analyticsPages.find((item) => item.id === current)?.tab,
);

// Memory holds no settings: its number is the accounts that need attention, and
// what is not about an account (nobody learns, a deletion is left) is a mark.
const memoryNotes: Pick<SectionIndexItem, "count" | "mark"> = $derived.by(
	() => {
		const other = $memoryTroubles.find(({ kind }) => kind !== "accounts");
		return {
			count: $memoryTroubles.find(({ kind }) => kind === "accounts")?.count,
			mark:
				other &&
				$t(MEMORY_TROUBLE_WORDS[other.kind].title, { count: other.count }),
		};
	},
);

const items: SectionIndexItem[] = $derived([
	...SYSTEM_PAGE_IDS.map((id) => ({
		id: systemAnchor(id),
		label: $t(SYSTEM_PAGE_LABEL_KEY[id]),
		group: $t("settings_systemTab"),
		...(id === "memory" ? memoryNotes : { count: dirtyByPage[id] }),
		testId: `admin-section-${systemAnchor(id)}`,
	})),
	{
		id: "users",
		label: $t("settings_usersTab"),
		icon: Users,
		count: userCount,
		testId: "admin-section-users",
	},
	{
		id: "campaigns",
		label: $t("settings_campaignsTab"),
		icon: Megaphone,
		testId: "admin-section-campaigns",
	},
	...analyticsPages.map(({ id, label }) => ({
		id,
		label: $t(label),
		group: $t("admin.analytics"),
		testId: `admin-section-${id}`,
	})),
]);

onMount(() => void checkMemoryAttention());

function resetPaneScroll() {
	scrollRoot?.scrollTo({ top: 0, behavior: "instant" });
}

function selectSystemPage(id: SystemPageId) {
	const anchor = systemAnchor(id);
	if (anchor === current) return;
	const url = new URL(window.location.href);
	url.hash = anchor;
	pushState(url, page.state);
	current = anchor;
	resetPaneScroll();
}

let adminConfig = $state<Record<string, string>>(
	untrack(() =>
		Object.fromEntries(
			data.adminConfigKeys
				.filter((key) => key in data.currentConfigValues)
				.map((key) => [key, data.currentConfigValues[key]]),
		),
	),
);
let adminConfigSaved = $state<Record<string, string>>({});
let adminSaving = $state(false);
let adminError = $state(false);

let rejected = $state<Record<string, { value: string; reason: string }>>({});
const currentRefusals = $derived(
	Object.fromEntries(
		Object.entries(rejected).filter(
			([key, field]) => adminConfig[key] === field.value,
		),
	),
);
provideFieldRefusals((key) => currentRefusals[key]?.reason);
function clearSaveError() {
	adminError = false;
	rejected = {};
}

async function saveAdminConfig(
	patch: Record<string, string>,
): Promise<boolean> {
	adminSaving = true;
	clearSaveError();
	try {
		await updateAdminConfig(patch);
	} catch (error) {
		if (error instanceof ApiError && error.fieldErrors) {
			rejected = Object.fromEntries(
				Object.entries(error.fieldErrors).map(([key, reason]) => [
					key,
					{ value: patch[key], reason },
				]),
			);
		}
		adminError = true;
		return false;
	} finally {
		adminSaving = false;
	}
	void invalidate("app:shell");
	return true;
}

let analyticsData = $state<AnalyticsResponse | null>(null);
let analyticsLoading = $state(false);
let analyticsError = $state("");
let analyticsRequested = false;
let analyticsMounted = $state(false);
let displayedAnalyticsTab = $state<SystemTab>("overview");
let selectedSystemMonth = $state<string | null>(currentAnalyticsMonth());
let adminUsers = $state<
	Array<{ id: string; email: string; name: string | null }>
>([]);
let excludedUserIds = $state<string[]>(
	untrack(() => {
		const key = "ANALYTICS_EXCLUDED_USER_IDS";
		return key in data.configOverrides
			? parseExcludedUsers(data.currentConfigValues[key])
			: [];
	}),
);
const analyticsUsers = $derived.by(() => {
	const activeIds = new Set(adminUsers.map((user) => user.id));
	return [
		...adminUsers,
		...(analyticsData?.analyticsUsers ?? [])
			.filter((user) => !activeIds.has(user.userId))
			.map((user) => ({
				id: user.userId,
				email: user.email ?? "",
				name: user.name ?? user.email ?? user.userId,
			})),
	];
});
const modelIcons = $derived(
	Object.fromEntries(
		data.availableModels.map((model) => [model.id, model.iconUrl ?? null]),
	),
);
let analyticsRequest = 0;

function parseExcludedUsers(raw: string | undefined): string[] {
	try {
		const parsed: unknown = JSON.parse(raw ?? "[]");
		if (Array.isArray(parsed) && parsed.every((id) => typeof id === "string"))
			return parsed;
	} catch {
		// An invalid override is treated as an empty exclusion list.
	}
	return [];
}

async function loadAnalytics() {
	const request = ++analyticsRequest;
	const month = selectedSystemMonth ?? undefined;
	analyticsLoading = true;
	analyticsError = "";
	try {
		const next = await fetchAnalytics(
			import.meta.env.DEV,
			month,
			"weekly",
			month,
		);
		if (request === analyticsRequest) analyticsData = next;
	} catch (error) {
		if (request === analyticsRequest)
			analyticsError = error instanceof Error ? error.message : String(error);
	} finally {
		if (request === analyticsRequest) analyticsLoading = false;
	}
}

function changeMonth(month: string | null) {
	selectedSystemMonth = month;
	void loadAnalytics();
}

async function changeExcludedUsers(userIds: string[]) {
	const serialized = JSON.stringify(userIds);
	await updateAdminConfig({ ANALYTICS_EXCLUDED_USER_IDS: serialized });
	excludedUserIds = userIds;
	await loadAnalytics();
}

$effect(() => {
	if (!analyticsTab) return;
	displayedAnalyticsTab = analyticsTab;
	if (analyticsRequested) return;
	analyticsRequested = true;
	analyticsMounted = true;
	untrack(() => {
		void loadAnalytics();
		void fetchAdminUsers()
			.then((users) => {
				if (adminUsers.length === 0) {
					adminUsers = users;
					userCount = users.length;
				}
			})
			.catch(() => {});
	});
});
</script>

<div class="flex h-full min-h-0 w-full flex-1 flex-col overflow-y-auto" bind:this={scrollRoot} data-page-column data-testid="admin-scroller">
	<div class="admin-shell mx-auto w-full" bind:this={columnEl}>
		<a href="/settings" class="btn-ghost mb-4">
			<ChevronLeft size={16} aria-hidden="true" />
			{$t("common.backToSettings")}
		</a>
		<h1 class="page-title mb-5">{$t("settingsAdministration")}</h1>
		<SectionLayout>
			{#snippet index()}
				<SectionIndex {items} bind:current mode="switch" ariaLabel={$t("settingsAdministration")} {scrollRoot} {columnEl} onSelect={resetPaneScroll} />
			{/snippet}
			<div hidden={!systemPage}>
				<SettingsAdminSystemPane
					current={systemPage}
					onSelect={selectSystemPage}
					onDirtyCounts={(counts) => (dirtyByPage = counts)}
					bind:adminConfig
					bind:adminConfigSaved
					envDefaults={data.envDefaults}
					availableModels={data.availableModels}
					{adminSaving}
					{adminError}
					refusalReason={Object.values(currentRefusals)[0]?.reason}
					onSaveAdminConfig={saveAdminConfig}
					onDiscard={clearSaveError}
				/>
			</div>
			{#if usersMounted || current === "users"}
				<AdminUsers
					active={current === "users"}
					currentUserId={data.currentUserId}
					adminHasTwoStep={data.adminHasTwoStep}
					modelNames={data.modelNames}
					onCount={(count) => (userCount = count)}
					onUsers={(users) => (adminUsers = users)}
				/>
			{/if}
			{#if current === "campaigns"}
				<SettingsAdminCampaignsPane />
			{/if}
			{#if analyticsMounted}
				<div hidden={!analyticsTab}>
					<SettingsSystemAnalytics
						activeTab={displayedAnalyticsTab}
						analyticsData={analyticsData}
						{analyticsLoading}
						{analyticsError}
						modelNames={data.modelNames}
						{modelIcons}
						onRetry={loadAnalytics}
						{selectedSystemMonth}
						onSystemMonthChange={changeMonth}
						allUsers={analyticsUsers}
						{excludedUserIds}
						onExcludedUsersChange={changeExcludedUsers}
					/>
				</div>
			{/if}
		</SectionLayout>
	</div>
</div>

<style>
	.admin-shell {
		max-width: calc(224px + var(--space-xl) + 880px + 2 * var(--space-lg));
		padding: var(--space-lg);
	}
	@media (max-width: 639px) {
		.admin-shell {
			padding: var(--space-md);
		}
	}
</style>
