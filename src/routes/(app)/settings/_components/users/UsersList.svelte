<script lang="ts">
import { ChevronRight } from "@lucide/svelte";
import { t } from "$lib/i18n";
import type { AdminManagedUserSummary } from "$lib/server/services/user-admin";
import { uiLanguage } from "$lib/stores/settings";
import { describeLastActive, userInitials, userLabel } from "./users-table";

let {
	users,
	currentUserId,
	now,
	onSelect,
}: {
	users: AdminManagedUserSummary[];
	currentUserId: string;
	now: number;
	onSelect: (id: string) => void;
} = $props();

function lastActiveText(user: AdminManagedUserSummary): string {
	const descriptor = describeLastActive(user.lastActiveAt, now);
	switch (descriptor.kind) {
		case "never":
			return $t("admin.users.lastActive.never");
		case "now":
			return $t("admin.users.lastActive.now");
		case "minutes":
			return $t("admin.users.lastActive.minutes", { count: descriptor.value });
		case "hours":
			return $t("admin.users.lastActive.hours", { count: descriptor.value });
		case "yesterday":
			return $t("admin.users.lastActive.yesterday");
		case "days":
			return $t("admin.users.lastActive.days", { count: descriptor.value });
		default:
			return new Intl.DateTimeFormat($uiLanguage, {
				dateStyle: "medium",
			}).format(new Date(descriptor.value));
	}
}
</script>

<ul class="list" data-kit>
	{#each users as user (user.id)}
		<li class="list-row" data-testid="admin-user-row" data-user-id={user.id}>
			<button type="button" class="list-main gap-2 sm:gap-3" aria-haspopup="dialog" onclick={() => onSelect(user.id)}>
				<span class="avatar avatar--md" data-kit aria-hidden="true">{userInitials(user)}</span>
				<span class="list-text">
					<span class="list-title">{userLabel(user)}</span>
					<span class="list-meta" data-testid="admin-user-last-active-cell">
						{lastActiveText(user)}{#if user.id === currentUserId} · {$t('admin.users.you')}{/if}{#if user.role === 'admin'} · {$t('admin.admin')}{/if}
					</span>
				</span>
				<span class="chip chip--sm max-w-[42%] shrink-0" class:text-success={user.twoStepEnabled} data-testid="admin-user-two-step">
					<span class="chip-label">{$t(user.twoStepEnabled ? 'admin.users.twoStepBadgeOn' : 'admin.users.twoStepBadgeOff')}</span>
				</span>
				<ChevronRight size={16} class="shrink-0 text-text-muted" aria-hidden="true" />
			</button>
		</li>
	{/each}
</ul>
